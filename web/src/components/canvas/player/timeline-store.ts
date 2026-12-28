import { create } from 'zustand';
import type { ActionTarget } from 'oak-format/engine/model/scene/data.js';
import { useDoc } from '../../../store/doc';
import { useUi } from '../../../store/ui';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import { samePlace, type ActionPlace } from './action-tree';
import { followAction, stepIdNow, useStepIds, type Followed } from './step-ids';
import { useEdited } from './edited-case';
import { useAnimationPanel } from './store';
import type { PickWant } from './targets';

/** A question to the canvas: the pieces that a person presses go to `onDone`. */
export interface PiecePick {
  want: PickWant;
  /** What is picked already. */
  start?: readonly ActionTarget[];
  onDone: (found: readonly ActionTarget[]) => void;
}
/** The connections of a trace, or the boxes of the next steps: each one is written as soon as it is pressed. */
export type Pick = PiecePick | { want: 'calls' | 'steps' };

export const ZOOM_MAX = 32;

interface TimelineState {
  /** False when only the head of the timeline is seen. */
  open: boolean;
  /** The instant that the canvas shows; undefined for the still drawing, which is the one that is edited. */
  atMs: number | undefined;
  playing: boolean;
  /** 1 shows the whole round. */
  zoom: number;
  snap: boolean;
  /** The action that is being edited, in the panel and in the timeline. */
  chosen: ActionPlace | undefined;
  /** The step that is open in the list, by its number of `step-ids`; `null` once a person closed it. */
  opened: number | null | undefined;
  pick: Pick | undefined;
  setOpen: (open: boolean) => void;
  seek: (atMs: number) => void;
  play: (from?: number) => void;
  pause: () => void;
  /** Back to the still drawing. */
  leave: () => void;
  setZoom: (zoom: number) => void;
  setSnap: (snap: boolean) => void;
  /** Its step opens with it. */
  choose: (place: ActionPlace | undefined) => void;
  openStep: (step: number | undefined) => void;
  ask: (pick: Pick | undefined) => void;
}

/** The chosen action, wherever it is in the file by now. */
let followed: Followed | undefined;

const STILL = { atMs: undefined, playing: false } as const;

export const useTimeline = create<TimelineState>()((set) => ({
  open: true,
  ...STILL,
  zoom: 1,
  snap: true,
  chosen: undefined,
  opened: undefined,
  pick: undefined,
  setOpen: (open) => set({ open }),
  seek: (atMs) => set({ atMs: Math.max(0, atMs), playing: false }),
  play: (from) => set((s) => ({ atMs: from ?? s.atMs ?? 0, playing: true })),
  pause: () => set({ playing: false }),
  leave: () => set(STILL),
  setZoom: (zoom) => set({ zoom: Math.min(ZOOM_MAX, Math.max(1, zoom)) }),
  setSnap: (snap) => set({ snap }),
  choose: (chosen) => {
    followed = chosen && followAction(chosen);
    set(chosen ? { chosen, opened: stepIdNow(chosen.step) } : { chosen });
  },
  openStep: (step) => set((s) => ({ opened: step === undefined ? null : stepIdNow(step), chosen: s.chosen?.step === step ? s.chosen : undefined })),
  ask: (pick) => set(pick ? { pick, ...STILL } : { pick }),
}));

/** Which step of the list is open. The only one that there is opens by itself. */
export function useOpenStep(): number | undefined {
  const { at, steps } = useStepIds();
  const opened = useTimeline((s) => s.opened);
  if (opened === undefined) return steps.length === 1 ? 0 : undefined;
  const found = steps.findIndex((_, i) => at.get(String(i)) === opened);
  return found < 0 ? undefined : found;
}

/** What a person was about to change is not in the file any more. */
export const sayGone = (): void => useUi.getState().notify(panelTexts().sync.lostField);

const forget = (): void => useTimeline.setState({ ...STILL, zoom: 1, chosen: undefined, opened: undefined, pick: undefined });

useDoc.subscribe((s, prev) => {
  if (s.file !== prev.file || s.page !== prev.page) return forget();
  const { chosen } = useTimeline.getState();
  if (s.text === prev.text || !chosen || !followed) return;
  const now = followed.action();
  if (!samePlace(now, chosen)) useTimeline.setState({ chosen: now, ...(now ? { opened: stepIdNow(now.step) } : {}) });
});
useAnimationPanel.subscribe((s, prev) => {
  if ((!s.open && prev.open) || s.tab !== prev.tab) forget();
});
useEdited.subscribe((s, prev) => {
  // A new name is the same case.
  if (s.place !== prev.place && (s.place?.kind !== prev.place?.kind || s.at !== prev.at)) forget();
});
useTimeline.subscribe((s, prev) => {
  if (s.pick !== prev.pick) useUi.setState({ picking: s.pick !== undefined });
});
