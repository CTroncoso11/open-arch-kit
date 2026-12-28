import { lazy, Suspense, useRef, type KeyboardEvent } from 'react';
import { shellTexts } from '../../../../src/i18n/shell.ts';
import { fourPanelTexts } from '../../../../src/i18n/four-panel.ts';
import { useUi } from '../../store/ui';
import { useDataPanel } from '../data/store';
import { TOUCH_TARGET } from '../ui/Button';
import { PILL, PILL_OFF, PILL_ON, PILL_TRACK } from '../ui/Segmented';
import { PanelStrip } from './panels/PanelHeader';
import { LOOK_TABS, openSidePanel, type LookTab } from './side-panels';

const TEXTS = shellTexts().panels;
const FOUR = fourPanelTexts().tabs;
const LABELS: Readonly<Record<LookTab, string>> = { styles: TEXTS.styles, motions: TEXTS.motions, data: TEXTS.data, constants: FOUR.constants, templates: FOUR.templates, packages: FOUR.packages };

const StylesPanel = lazy(() => import('../styles/StylesPanel').then((m) => ({ default: m.StylesPanel })));
const MotionPanel = lazy(() => import('../motion/MotionPanel').then((m) => ({ default: m.MotionPanel })));
const DataPanel = lazy(() => import('../data/DataPanel').then((m) => ({ default: m.DataPanel })));
const ConstantsPanel = lazy(() => import('../styles/ConstantsPanel').then((m) => ({ default: m.ConstantsPanel })));
const TemplatesPanel = lazy(() => import('../styles/TemplatesPanel').then((m) => ({ default: m.TemplatesPanel })));
const PackagesPanel = lazy(() => import('../styles/PackagesPanel').then((m) => ({ default: m.PackagesPanel })));
const PANELS = { styles: StylesPanel, motions: MotionPanel, data: DataPanel, constants: ConstantsPanel, templates: TemplatesPanel, packages: PackagesPanel } as const satisfies Record<LookTab, unknown>;

const PANEL_ID = 'oak-look-panel';
const tabId = (tab: LookTab): string => `oak-look-${tab}`;
const STEPS: Readonly<Record<string, (at: number) => number>> = {
  ArrowRight: (at) => at + 1,
  ArrowLeft: (at) => at - 1,
  Home: () => 0,
  End: () => LOOK_TABS.length - 1,
};

/** The library of the file: its styles, its animations, its data and what format 4 brings, with the tabs to go from one to another. */
export function LookPanels({ tab }: { tab: LookTab }) {
  const tabs = useRef<HTMLDivElement>(null);
  const move = (e: KeyboardEvent): void => {
    const next = STEPS[e.key]?.(LOOK_TABS.indexOf(tab));
    const to = next === undefined ? undefined : LOOK_TABS.at(next % LOOK_TABS.length);
    if (to === undefined) return;
    e.preventDefault();
    openSidePanel(to);
    tabs.current?.querySelector<HTMLElement>(`#${tabId(to)}`)?.focus();
  };
  const go = (id: LookTab): void => {
    const { sheet, setSheet } = useUi.getState();
    if (sheet === 'peek') setSheet('half');
    if (tab !== id) openSidePanel(id);
  };
  const Panel = PANELS[tab];
  // The step that asks for a type has the header for itself.
  const isInside = useDataPanel((s) => s.isAdding) && tab === 'data';
  return (
    <div className="flex min-h-0 min-w-0 flex-col bg-white">
      {!isInside && (
        <PanelStrip>
          <div className="px-2.5 pt-1 pb-2.5">
            <div ref={tabs} role="tablist" aria-label={TEXTS.library} onKeyDown={move} className={`grid grid-cols-[repeat(3,minmax(min-content,1fr))] overflow-hidden ${PILL_TRACK}`}>
              {LOOK_TABS.map((id) => (
                <button
                  key={id}
                  id={tabId(id)}
                  type="button"
                  role="tab"
                  aria-selected={tab === id}
                  aria-controls={PANEL_ID}
                  tabIndex={tab === id ? 0 : -1}
                  onClick={() => go(id)}
                  className={`min-h-8 min-w-0 truncate px-1 text-[13px] pointer-coarse:text-[14px] ${PILL} ${TOUCH_TARGET} ${tab === id ? PILL_ON : PILL_OFF}`}
                >
                  {LABELS[id]}
                </button>
              ))}
            </div>
          </div>
        </PanelStrip>
      )}
      <div id={PANEL_ID} role="tabpanel" {...(isInside ? { 'aria-label': LABELS[tab] } : { 'aria-labelledby': tabId(tab) })} className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] [&>*]:border-l-0">
        <Suspense fallback={<div aria-busy className="min-h-0 bg-white" />}>
          <Panel />
        </Suspense>
      </div>
    </div>
  );
}
