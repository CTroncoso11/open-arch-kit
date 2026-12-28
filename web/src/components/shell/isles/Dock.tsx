import { lazy, Suspense, useDeferredValue, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { islesTexts } from '../../../../../src/i18n/isles.ts';
import { useCommentable } from '../../../store/doc';
import { useSelection } from '../../../store/selection';
import { useTools } from '../../../store/tools';
import { useLayout, useUi } from '../../../store/ui';
import { usePlayer } from '../../canvas/player/store';
import { SelectionDock } from '../../canvas/SelectionDock';
import { Glyph } from '../../ui/Glyph';
import { ActionButton, controlClass, IsleLine } from '../../ui/Isle';
import { Morph } from '../../ui/Morph';
import { useActions } from '../actions/catalog';
import type { ActionId } from '../actions/types';
import { closeSheet } from '../panels/one-sheet';
import { DockMenu } from './DockMenus';
import { CHOSEN, DRAW_IDS, Highlight, PANEL_IDS, ToolButton } from './ToolButtons';

const PlayerDock = lazy(() => import('../../canvas/player/PlayerDock').then((m) => ({ default: m.PlayerDock })));

const DESKTOP: readonly ActionId[] = [...DRAW_IDS, 'shapes'];
const BASIC_SHAPES: readonly ActionId[] = ['rect', 'ellipse', 'diamond'];
const PHONE_ADD: readonly ActionId[] = [...BASIC_SHAPES, 'text', 'comment', 'shapes'];
const PHONE_PANELS: readonly ActionId[] = [...PANEL_IDS, 'assist'];
/** The panels to go from one to another while one of them is open. */
const PHONE_TABS: readonly ActionId[] = ['steps', 'props', 'styles', 'comments'];
/** What the tabs take with «Rehacer», which is the first to go. */
const TABS_ROOM = 340;
/** The padding of the dock at both sides of its content. */
const PADDING = 12;
/** Desktop with little room: first «Reproducir» loses its name, then the basic shapes go inside «Agregar». */
const UNNAMED = 1;
const FOLDED = 2;

type DockView = 'play' | 'panels' | 'selection' | 'tools';

/** What takes the keyboard when the button that had it goes away with what the dock held. */
const NEXT_FOCUS: Partial<Record<DockView, string>> = { panels: '[data-chosen]', tools: '[data-opens="panels"]' };
const ANY_BUTTON = 'button:not(:disabled)';

/** The dock floats over the free part of the canvas: what it holds says what it is for now. */
export function Dock() {
  const { mobile, hasPanel } = useLayout();
  const isPlaying = usePlayer((s) => s.preset !== undefined);
  const hasSelection = useSelection((s) => s.selection.kind !== 'none');
  // Who can edit can comment too.
  const commentable = useCommentable();
  // While its code loads, the dock stays as it is.
  const isPlayerReady = useDeferredValue(isPlaying);
  const view: DockView = isPlaying && isPlayerReady ? 'play' : hasPanel ? 'panels' : mobile && commentable && hasSelection ? 'selection' : 'tools';
  const wide = mobile ? 'w-full' : '';
  const root = useRef<HTMLDivElement>(null);
  const hadFocus = useRef(false);
  useLayoutEffect(() => {
    const dock = root.current;
    const next = NEXT_FOCUS[view];
    if (hadFocus.current) ((next ? dock?.querySelector<HTMLElement>(next) : null) ?? dock?.querySelector<HTMLElement>(ANY_BUTTON))?.focus({ preventScroll: true });
    hadFocus.current = false;
  }, [view]);
  return (
    <div
      ref={root}
      data-dock={view}
      className="pointer-events-none absolute right-[var(--room-right)] bottom-[calc(12px+env(safe-area-inset-bottom))] left-[var(--room-left)] z-30 flex justify-center transition-[left,right] duration-500 ease-grow has-[[aria-expanded=true]]:z-40"
    >
      <div data-isle className={`pointer-events-auto flex ${wide}`}>
        <Morph view={view} className={`rounded-leaf bg-bar px-1.5 text-on-bar shadow-isle ${mobile ? 'w-full py-2' : 'py-[7px]'}`}>
          <Suspense fallback={<DockTools />}>
            <Leaving key={view} dock={root} hadFocus={hadFocus}>
              {view === 'play' ? <PlayerDock /> : view === 'panels' ? <DockPanels /> : view === 'selection' ? <SelectionDock /> : <DockTools />}
            </Leaving>
          </Suspense>
        </Morph>
      </div>
    </div>
  );
}

interface LeavingProps {
  dock: RefObject<HTMLElement | null>;
  hadFocus: RefObject<boolean>;
  children: ReactNode;
}

/** Sees whether what it holds has the keyboard, just before it goes away. */
function Leaving({ dock, hadFocus, children }: LeavingProps) {
  useLayoutEffect(
    () => () => {
      hadFocus.current = dock.current?.contains(document.activeElement) ?? false;
    },
    [dock, hadFocus],
  );
  return children;
}

/** The first level whose content fits in `room`; each one is measured the first time it is shown. */
function useFit(box: RefObject<HTMLElement | null>, room: number): number {
  const [needs, setNeeds] = useState<readonly number[]>([]);
  const level = Math.min(FOLDED, needs.filter((need) => need > room).length);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = (): void => {
      const width = el.offsetWidth;
      if (width > 0 && needs[level] !== width + PADDING) setNeeds(Object.assign([...needs], { [level]: width + PADDING }));
    };
    measure();
    if (typeof ResizeObserver !== 'function') return;
    const sizes = new ResizeObserver(measure);
    sizes.observe(el);
    return () => sizes.disconnect();
  });

  return level;
}

/** One of the panels, in the dock of a phone; a sheet that is at its lowest comes up with it. */
function PanelTab({ id }: { id: ActionId }) {
  const action = useActions()[id];
  const isOpen = action.on === true;
  const go = (): void => {
    if (!isOpen) action.run();
    const { sheet, setSheet } = useUi.getState();
    if (sheet === 'peek') setSheet('half');
  };
  const name = id === 'steps' ? islesTexts().groups.animation : action.name;
  return (
    <ActionButton
      action={{ ...action, name, keys: undefined, badge: isOpen ? undefined : action.badge, run: go }}
      surface="dock"
      highlighted
      className={`max-w-[62px] flex-1! ${isOpen ? CHOSEN : ''}`}
      data-chosen={isOpen || undefined}
    />
  );
}

/** While a panel is open on a phone: the panels, the history and the way back to the tools. */
function DockPanels() {
  const { undo, redo } = useActions();
  const { roomLeft, roomRight } = useLayout();
  const viewport = useUi((s) => s.viewport);
  const { zones, backToTools } = islesTexts();
  // With no tools in sight, a touch only chooses.
  useEffect(() => useTools.getState().setTool('select'), []);
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    e.preventDefault();
    closeSheet();
  };
  return (
    <div role="toolbar" aria-label={zones.panels} aria-orientation="horizontal" onKeyDown={onKeyDown} className="relative flex w-full items-center justify-evenly">
      <Highlight />
      {PHONE_TABS.map((id) => (
        <PanelTab key={id} id={id} />
      ))}
      <IsleLine />
      <ActionButton action={undo} surface="dock" />
      {viewport - roomLeft - roomRight >= TABS_ROOM && <ActionButton action={redo} surface="dock" />}
      <button type="button" aria-label={backToTools} data-tip={backToTools} onClick={closeSheet} className={controlClass('dock')}>
        <Glyph name="select" />
      </button>
    </div>
  );
}

function DockTools() {
  const { device, roomLeft, roomRight } = useLayout();
  const viewport = useUi((s) => s.viewport);
  const actions = useActions();
  const box = useRef<HTMLDivElement>(null);
  const level = useFit(box, device === 'desktop' ? viewport - roomLeft - roomRight : Infinity);
  const history = (
    <>
      <ActionButton action={actions.undo} surface="dock" />
      <ActionButton action={actions.redo} surface="dock" />
    </>
  );
  const play = <ActionButton action={actions.play} surface="dock" ember named={level < UNNAMED} />;

  return (
    <div
      ref={box}
      role="toolbar"
      aria-label={islesTexts().zones.tools}
      aria-orientation="horizontal"
      className={`relative flex items-center ${device === 'mobile' ? 'w-full justify-evenly' : 'w-max gap-0.5'}`}
    >
      <Highlight />
      {device === 'mobile' && (
        <>
          <ToolButton id="select" />
          <DockMenu id="add" ids={PHONE_ADD} origin="bottom-left" />
          <ToolButton id="arrow" />
          <IsleLine />
          {history}
          <IsleLine />
          <DockMenu id="panels" ids={PHONE_PANELS} origin="bottom-right" />
        </>
      )}
      {device === 'tablet' && (
        <>
          {history}
          <IsleLine />
          {play}
          <IsleLine />
          <DockMenu id="panels" ids={PANEL_IDS} origin="bottom-right" />
        </>
      )}
      {device === 'desktop' && (
        <>
          {level < FOLDED ? (
            DESKTOP.map((id) => <ToolButton key={id} id={id} />)
          ) : (
            <>
              <ToolButton id="select" />
              <DockMenu id="add" ids={BASIC_SHAPES} origin="bottom-left" />
              {(['text', 'arrow', 'comment', 'shapes'] as const).map((id) => (
                <ToolButton key={id} id={id} />
              ))}
            </>
          )}
          <IsleLine />
          {history}
          <IsleLine />
          {play}
        </>
      )}
    </div>
  );
}
