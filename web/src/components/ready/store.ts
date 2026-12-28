import { create } from 'zustand';
import { useDoc } from '../../store/doc';
import { useAnimationPanel } from '../canvas/player/store';
import { openSidePanel } from '../shell/side-panels';
import type { ReadyGroup, ReadyOrder, ReadyPlace, ReadyPick } from './pieces';

export type MotionView = 'ready' | 'own';

const START = {
  picked: undefined,
  roles: {},
  targets: [],
  knob: undefined,
  order: 'flechas',
  place: 'append',
  asking: undefined,
  run: 0,
} as const satisfies Partial<ReadyState>;

interface ReadyState {
  /** What the panel of the animations shows; undefined until a person says it. */
  view: MotionView | undefined;
  group: ReadyGroup;
  picked: ReadyPick | undefined;
  /** The boxes that a person chose; the others are guessed. */
  roles: Readonly<Record<string, string>>;
  /** What a motion moves: an id, or `a->b` for a connection. */
  targets: readonly string[];
  knob: number | undefined;
  order: ReadyOrder;
  place: ReadyPlace;
  /** The role that the next press on the drawing answers. */
  asking: string | undefined;
  /** Goes up every time that the preview has to play. */
  run: number;
  setView: (view: MotionView) => void;
  setGroup: (group: ReadyGroup) => void;
  pick: (picked: ReadyPick, targets?: readonly string[]) => void;
  /** Changes what the piece does, and plays it again. */
  change: (next: Partial<Pick<ReadyState, 'roles' | 'targets' | 'knob' | 'order' | 'asking'>>) => void;
  setPlace: (place: ReadyPlace) => void;
  ask: (role: string | undefined) => void;
  replay: () => void;
}

export const useReady = create<ReadyState>()((set) => ({
  view: undefined,
  group: 'motion',
  ...START,
  setView: (view) => set({ view }),
  setGroup: (group) => set((s) => (group === s.group ? s : { ...START, group, place: s.place, run: s.run })),
  // The first piece that is added gives the file an animation of its own: the gallery stays.
  pick: (picked, targets) => set((s) => ({ view: 'ready', picked, targets: targets ?? s.targets, knob: undefined, asking: undefined, roles: picked.id === s.picked?.id ? s.roles : {}, run: s.run + 1 })),
  change: (next) => set((s) => ({ ...next, run: s.run + 1 })),
  setPlace: (place) => set({ place }),
  ask: (asking) => set({ asking }),
  replay: () => set((s) => ({ run: s.run + 1 })),
}));

/** Opens the gallery, from anywhere in the editor. */
export function openReady(group?: ReadyGroup): void {
  const ready = useReady.getState();
  ready.setView('ready');
  if (group) ready.setGroup(group);
  openSidePanel('motions');
}

/** The ready cases, in the place of the list of the cases of the diagram. */
export const useReadyCases = create<{ open: boolean }>()(() => ({ open: false }));

useDoc.subscribe((s, prev) => {
  if (s.file === prev.file && s.page === prev.page) return;
  useReady.setState(START);
  useReadyCases.setState({ open: false });
});
useAnimationPanel.subscribe((s) => {
  if ((!s.open || s.tab !== 'cases') && useReadyCases.getState().open) useReadyCases.setState({ open: false });
});
