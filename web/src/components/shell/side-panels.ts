import { useComments } from '../../store/comments';
import { readTab, writeTab } from '../../store/browser-storage';
import { layoutOf, useUi } from '../../store/ui';
import { useAnimationPanel } from '../canvas/player/store';
import { openData, useDataPanel } from '../data/store';
import type { DataKind } from '../data/kinds';
import { useMotionPanel } from '../motion/store';
import { useReview } from '../review/store';
import { useConstantsPanel, usePackagesPanel, useTemplatesPanel } from '../styles/four-store';
import { useStylesPanel } from '../styles/store';

/* The panels that take the right card in place of the properties. Only one of them is open. */

/** The library of the file, one tab for each. */
export const LOOK_TABS = ['styles', 'motions', 'data', 'constants', 'templates', 'packages'] as const;
export type LookTab = (typeof LOOK_TABS)[number];
export type SidePanel = 'comments' | 'review' | 'animation' | LookTab;

interface OpenState {
  open: boolean;
  setOpen: (open: boolean) => void;
}
interface PanelStore {
  getState(): OpenState;
  subscribe(listener: (state: OpenState, before: OpenState) => void): () => void;
}

const STORES: Readonly<Record<SidePanel, PanelStore>> = {
  comments: useComments,
  review: useReview,
  animation: useAnimationPanel,
  styles: useStylesPanel,
  motions: useMotionPanel,
  data: useDataPanel,
  constants: useConstantsPanel,
  templates: useTemplatesPanel,
  packages: usePackagesPanel,
};
const stores = Object.values(STORES);

/** Closes the open panel, unless it is `except`; false when there is none. */
export function closeSidePanels(except?: PanelStore): boolean {
  const open = stores.filter((store) => store !== except && store.getState().open);
  for (const store of open) store.getState().setOpen(false);
  return open.length > 0;
}

export const openSidePanel = (panel: SidePanel): void => STORES[panel].getState().setOpen(true);

for (const store of stores) {
  store.subscribe((state, before) => {
    if (state.open && !before.open) {
      closeSidePanels(store);
      useUi.getState().setSide(true);
    } else if (!state.open && before.open && !stores.some((other) => other.getState().open)) useUi.getState().setSide(false);
  });
}

// The palette and the code take the place of the right sheet on a phone: the panel that was in it closes with it.
useUi.subscribe((state, before) => {
  if (!state.showSide && before.showSide) closeSidePanels();
});

/** Shows the properties, in place of the panel that is open; a second time, hides them. */
export function toggleProperties(): void {
  if (closeSidePanels()) useUi.getState().setSide(true);
  else useUi.getState().toggleSide();
}

/** Shows the properties, in place of the panel that is open. */
export function showProperties(): void {
  closeSidePanels();
  useUi.getState().setSide(true);
}

/** Hides the right card, whatever it has. */
export function closeSide(): void {
  closeSidePanels();
  useUi.getState().setSide(false);
}

const KEPT = 'oak-kept-panel';

/** Remembers the open panel over a reload of this tab. */
export function keepSidePanel(): void {
  writeTab(KEPT, Object.entries(STORES).find(([, store]) => store.getState().open)?.[0]);
}

if (typeof window !== 'undefined') window.addEventListener('pagehide', keepSidePanel);

/** What had a panel of its own before all the data were together. */
const OLD_PANELS: Readonly<Record<string, DataKind>> = { packets: 'packet', bodies: 'body' };

/** Opens the panel that was open before that reload; it counts once. On a phone it would cover the drawing. */
export function openKeptPanel(): void {
  const kept = readTab(KEPT);
  writeTab(KEPT, undefined);
  if (kept === undefined || layoutOf(useUi.getState()).mobile) return;
  const kind = Object.hasOwn(OLD_PANELS, kept) ? OLD_PANELS[kept] : undefined;
  if (kind) return openData(kind);
  Object.entries(STORES).find(([panel]) => panel === kept)?.[1].getState().setOpen(true);
}

export const isLookTab = (panel: string | undefined): panel is LookTab => LOOK_TABS.some((tab) => tab === panel);

/** The open panel; undefined while the properties are there. */
export function useSidePanel(): SidePanel | undefined {
  const comments = useComments((s) => s.open);
  const review = useReview((s) => s.open);
  const animation = useAnimationPanel((s) => s.open);
  const styles = useStylesPanel((s) => s.open);
  const motions = useMotionPanel((s) => s.open);
  const data = useDataPanel((s) => s.open);
  const constants = useConstantsPanel((s) => s.open);
  const templates = useTemplatesPanel((s) => s.open);
  const packages = usePackagesPanel((s) => s.open);
  if (comments) return 'comments';
  if (review) return 'review';
  if (animation) return 'animation';
  if (styles) return 'styles';
  if (motions) return 'motions';
  if (data) return 'data';
  if (constants) return 'constants';
  if (templates) return 'templates';
  return packages ? 'packages' : undefined;
}
