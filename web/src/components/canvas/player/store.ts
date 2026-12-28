import { create } from 'zustand';
import type { Json } from 'oak-format/engine/model/model.js';
import type { PlayedTimeline } from 'oak-format/engine/motion/types.js';
import type { Showing } from 'oak-format/engine/player/stage.js';
import type { MotionPreset } from '../../../api/client';
import { useDoc } from '../../../store/doc';
import type { Playback } from './playback';

/** A case, from one of its steps, or all of them in a row; or what happens when a piece is touched. */
export type FirstPlay = { caseId: string; from?: number } | { tap: string } | 'all';

/** What the controls need to know of what is on screen, besides its time. */
export interface Played {
  timeline: PlayedTimeline;
  /** It is the animation of the diagram, and not one of its cases or what a touch does. */
  isOwn: boolean;
  /** It can go faster or slower: `speed` says how much. */
  hasSpeed: boolean;
  /** Which of its animations it is, in a drawing that can be touched. */
  showing?: Showing;
}

export const SPEEDS = [1, 2, 0.5] as const;
export type Speed = (typeof SPEEDS)[number];

interface PlayerState {
  preset: MotionPreset | undefined;
  /** Index of the step the playback starts at (undefined: the beginning). */
  from: number | undefined;
  /** It opens still, for a person to touch it and to choose its cases. */
  isTrying: boolean;
  /** What plays by itself when it opens to be tried. */
  first: FirstPlay | undefined;
  /** The animation of the file that plays by itself, without the steps. */
  motion: string | undefined;
  /** The last way it was played, for the button that only says «play». */
  last: MotionPreset;
  /** What is on screen, once it is loaded: its time moves with `seek`, `pause`, `play` and `only`. */
  playback: Playback | undefined;
  played: Played | undefined;
  speed: Speed;
  /** The drawing that plays is being made. */
  loading: boolean;
  /** The size of the drawing that plays, once it is on screen: the canvas under it keeps its own. */
  zoom: number | undefined;
  /** Goes up to make what plays again, with what the document says now. */
  run: number;
  play: (preset: MotionPreset, from?: number) => void;
  tryOut: (first?: FirstPlay) => void;
  playMotion: (name: string) => void;
  setPlayback: (playback: Playback | undefined, played?: Played) => void;
  setSpeed: (speed: Speed) => void;
  setLoading: (loading: boolean) => void;
  setZoom: (zoom: number | undefined) => void;
  repeat: () => void;
  close: () => void;
}

export const usePlayer = create<PlayerState>()((set) => ({
  preset: undefined,
  from: undefined,
  isTrying: false,
  first: undefined,
  motion: undefined,
  last: 'walkthrough',
  playback: undefined,
  played: undefined,
  speed: 1,
  loading: false,
  zoom: undefined,
  run: 0,
  // Asked again while it plays, it starts again.
  play: (preset, from) => set((s) => ({ preset, last: preset, from, isTrying: false, first: undefined, motion: undefined, run: s.preset === preset && s.from === from && !s.isTrying ? s.run + 1 : s.run })),
  tryOut: (first) => set((s) => ({ preset: 'scene', from: undefined, isTrying: true, first, motion: undefined, run: s.isTrying ? s.run + 1 : s.run })),
  playMotion: (motion) => set((s) => ({ preset: 'scene', from: undefined, isTrying: false, first: undefined, motion, run: s.run + 1 })),
  setPlayback: (playback, played) => set({ playback, played: playback && played }),
  setSpeed: (speed) => set({ speed }),
  setLoading: (loading) => set({ loading }),
  setZoom: (zoom) => set({ zoom }),
  repeat: () => set((s) => ({ run: s.run + 1 })),
  close: () => set({ preset: undefined, from: undefined, isTrying: false, first: undefined, motion: undefined, playback: undefined, played: undefined, loading: false }),
}));

useDoc.subscribe((s, prev) => {
  if (s.file !== prev.file) usePlayer.getState().close();
});

/** The steps of the animation, the cases, how long the calls take and the heat map. */
export const PANEL_TABS = ['steps', 'cases', 'times', 'heat'] as const;
export type PanelTab = (typeof PANEL_TABS)[number];

/** The times of the calls and the heat map are of the diagrams with boxes and connections. */
export const tabsFor = (type: Json | undefined): readonly PanelTab[] => (type === 'architecture' || type === 'flow' ? PANEL_TABS : ['steps', 'cases']);
/** The tab that is seen: the steps, when the diagram does not have the one that was open. */
export const tabFor = (tab: PanelTab, type: Json | undefined): PanelTab => (tabsFor(type).includes(tab) ? tab : 'steps');

interface AnimationPanelState {
  open: boolean;
  tab: PanelTab;
  setOpen: (open: boolean) => void;
  setTab: (tab: PanelTab) => void;
  /** Opens the panel in one of its tabs. */
  show: (tab: PanelTab) => void;
}

/** The animation panel takes the right column; `shell/side-panels.ts` closes the others. */
export const useAnimationPanel = create<AnimationPanelState>()((set) => ({
  open: false,
  tab: 'steps',
  setOpen: (open) => set({ open }),
  setTab: (tab) => set({ tab }),
  show: (tab) => set({ open: true, tab }),
}));
