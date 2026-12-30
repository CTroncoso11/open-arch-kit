import { lazy, Suspense, type ReactNode } from 'react';
import { animationTexts } from 'oak-format/engine/i18n/animation.js';
import { panelFrameTexts } from '../../../../../src/i18n/isle-panels.ts';
import { shellTexts } from '../../../../../src/i18n/shell.ts';
import { loadCodecs } from '../../../spec/codec';
import { EDGE, MAX_CODE, MAX_SIDE, MIN_CODE, MIN_SIDE, PALETTE_WIDTH, useLayout, useUi, type Layout, type PanelMode } from '../../../store/ui';
import { CommentsPanel } from '../../comments/CommentsPanel';
import { Inspector } from '../../inspector/Inspector';
import type { ActionId } from '../actions/types';
import { FilesPanel } from '../FilesPanel';
import { LookPanels } from '../LookPanels';
import { Palette } from '../Palette';
import { closeSide, isLookTab, useSidePanel, type SidePanel } from '../side-panels';
import { PanelCard, type CardLevel, type CardPlace } from './PanelCard';
import { useKept, type Kept } from './presence';
import type { Resizing, PanelSide } from './ResizeEdge';
import { Sheet } from './Sheet';

/** Files mode does not need them to draw: they load the first time they are shown. */
const CodePanel = lazy(() => Promise.all([import('../../code/CodePanel'), loadCodecs()]).then(([m]) => ({ default: m.CodePanel })));
const ReviewPanel = lazy(() => import('../../review/ReviewPanel').then((m) => ({ default: m.ReviewPanel })));
const AnimationPanel = lazy(() => import('../../canvas/player/AnimationPanel').then((m) => ({ default: m.AnimationPanel })));

type RightPanel = 'properties' | SidePanel;

const openerOf = (panel: RightPanel): ActionId => {
  if (panel === 'properties') return 'props';
  if (isLookTab(panel)) return 'styles';
  return panel === 'animation' ? 'steps' : panel;
};

function titleOf(panel: RightPanel): string {
  if (panel === 'animation') return animationTexts().panel.title;
  return shellTexts().panels[isLookTab(panel) ? 'library' : panel];
}

function rightContent(panel: RightPanel): ReactNode {
  if (panel === 'properties') return <Inspector />;
  if (panel === 'comments') return <CommentsPanel />;
  if (panel === 'review') return <ReviewPanel />;
  return panel === 'animation' ? <AnimationPanel /> : <LookPanels tab={panel} />;
}

/** How and where a panel is: kept as it was while it closes, when the layout has forgotten it already. */
type Place = CardPlace & { level: CardLevel | 'sheet' };

function placeOf(layout: Layout, mode: PanelMode, offset: number, width: number, keyboard = 0): Place | undefined {
  if (mode === 'hidden') return undefined;
  const { insets, device } = layout;
  const isOver = mode === 'drawer';
  // The islands of the top make room for a docked card, so it takes the whole height.
  return { level: layout.mobile ? 'sheet' : mode, offset, width, top: mode === 'docked' ? EDGE : insets.top, bottom: isOver && device === 'tablet' ? insets.bottom : keyboard + EDGE };
}

/** A drawer on the left leaves the tools of a tablet in sight, unless the code is already there. */
const leftDrawer = ({ device, code, insets }: Layout): number => (device === 'tablet' && code !== 'docked' ? insets.left : EDGE);

interface FloatingPanelProps {
  kept: Kept<Place>;
  side: PanelSide;
  title: string;
  opener: ActionId;
  onClose: () => void;
  away?: boolean;
  resizing?: Resizing;
  children: ReactNode;
}

function FloatingPanel({ kept: { shown, isLeaving, forget }, resizing, side, ...panel }: FloatingPanelProps) {
  if (!shown) return null;
  const presence = { isLeaving, onGone: forget };
  const { level, ...place } = shown;
  if (level === 'sheet') return <Sheet {...panel} {...presence} />;
  return <PanelCard {...panel} {...presence} {...place} side={side} origin={level === 'modal' ? 'top-left' : side} level={level} resizing={level === 'docked' && !isLeaving ? resizing : undefined} />;
}

const BUSY = <div aria-busy className="bg-white" />;

/** Every panel of the editor: cards beside the drawing, over it when there is no room, and sheets on a phone. */
export function PanelHost() {
  const layout = useLayout();
  const filesOpen = useUi((s) => s.filesOpen);
  const open: RightPanel = useSidePanel() ?? 'properties';
  const isPicking = useUi((s) => s.picking);
  const keyboard = useUi((s) => s.keyboard);
  const { togglePalette, toggleCode, closeFiles, setCodeWidth, setInspectorWidth } = useUi.getState();
  const { panels, common } = shellTexts();
  const { width: widthOf } = panelFrameTexts();

  const palette = useKept(placeOf(layout, layout.palette, layout.palette === 'docked' ? EDGE : leftDrawer(layout), PALETTE_WIDTH));
  const codeOffset = layout.code === 'drawer' ? leftDrawer(layout) : EDGE + (layout.palette === 'docked' ? PALETTE_WIDTH + EDGE : 0);
  const code = useKept(placeOf(layout, layout.code, codeOffset, layout.codeWidth, keyboard));
  const sidePlace = placeOf(layout, layout.side, EDGE, layout.sideWidth);
  const side = useKept<Place & { panel: RightPanel }>(sidePlace && { ...sidePlace, panel: open });
  const right = side.shown?.panel ?? open;
  const files = useKept<Place>(filesOpen ? { level: layout.mobile ? 'sheet' : 'modal', offset: EDGE, top: layout.insets.top, bottom: EDGE, width: PALETTE_WIDTH } : undefined);

  return (
    <>
      <FloatingPanel
        kept={code}
        side="left"
        title={panels.code}
        opener="code"
        onClose={toggleCode}
        resizing={{ label: widthOf(panels.code), width: layout.codeWidth, min: MIN_CODE, max: MAX_CODE, onWidth: setCodeWidth }}
      >
        <Suspense fallback={BUSY}>
          <CodePanel />
        </Suspense>
      </FloatingPanel>
      <FloatingPanel kept={palette} side="left" title={panels.palette} opener="shapes" onClose={togglePalette}>
        <Palette />
      </FloatingPanel>
      <FloatingPanel
        kept={side}
        side="right"
        title={titleOf(right)}
        opener={openerOf(right)}
        onClose={closeSide}
        away={layout.side === 'drawer' && open === 'animation' && isPicking}
        resizing={{ label: widthOf(titleOf(right)), width: layout.sideWidth, min: MIN_SIDE, max: MAX_SIDE, onWidth: setInspectorWidth }}
      >
        <Suspense fallback={BUSY}>{rightContent(right)}</Suspense>
      </FloatingPanel>
      <FloatingPanel kept={files} side="left" title={common.files} opener="files" onClose={closeFiles}>
        <FilesPanel />
      </FloatingPanel>
    </>
  );
}
