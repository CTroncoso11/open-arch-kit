import { create } from 'zustand';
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
const SIDE_PANELS = ['comments', 'review', 'animation', ...LOOK_TABS] as const;
export type SidePanel = (typeof SIDE_PANELS)[number];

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

/** The one that is open. Each panel opens with its own store too, and this follows it. */
const useSide = create<{ panel: SidePanel | undefined }>()(() => ({ panel: SIDE_PANELS.find((name) => STORES[name].getState().open) }));

/** Closes the open panel; false when there is none. */
export function closeSidePanels(): boolean {
  const { panel } = useSide.getState();
  if (panel) STORES[panel].getState().setOpen(false);
  return panel !== undefined;
}

export const openSidePanel = (panel: SidePanel): void => STORES[panel].getState().setOpen(true);

for (const panel of SIDE_PANELS) {
  STORES[panel].subscribe((state, before) => {
    if (state.open === before.open) return;
    const { panel: shown } = useSide.getState();
    if (state.open) {
      useSide.setState({ panel });
      if (shown && shown !== panel) STORES[shown].getState().setOpen(false);
      useUi.getState().setSide(true);
    } else if (shown === panel) {
      useSide.setState({ panel: undefined });
      useUi.getState().setSide(false);
    }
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
  writeTab(KEPT, useSide.getState().panel);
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
  const panel = SIDE_PANELS.find((name) => name === kept);
  if (panel) openSidePanel(panel);
}

export const isLookTab = (panel: string | undefined): panel is LookTab => LOOK_TABS.some((tab) => tab === panel);

/** The open panel; undefined while the properties are there. */
export const useSidePanel = (): SidePanel | undefined => useSide((s) => s.panel);
