import { useEffect, useMemo, useRef } from 'react';
import type { Json } from 'oak-format/engine/model/model.js';
import type { AnimateSpec, MotionPreset } from 'oak-format/engine/motion/types.js';
import { useSelection } from '../../../store/selection';
import { layoutOf, useLayout, useUi } from '../../../store/ui';
import { presetOf, roundOf, useRoundSource, type Round, type RoundSource } from './round';
import { useTimeline } from './timeline-store';
import { usePlayhead, useSceneStage } from './useSceneStage';

/* How the steps of the panel are played: on a phone in the drawing itself, under the sheet; else where the panel says. */

export interface StepsPlay {
  spec: AnimateSpec;
  preset: MotionPreset;
  source: RoundSource | undefined;
  round: Round | undefined;
  /** It plays in the drawing that is being edited, without the player. */
  isInPlace: boolean;
  /** From one of its steps, else from where it was left. */
  play: (step?: number) => void;
}

/** The handles of what is selected would stay over what moves. */
export function playInPlace(fromMs?: number): void {
  useSelection.getState().clear();
  useTimeline.getState().play(fromMs);
}

export function useStepsPlay(spec: AnimateSpec, type: Json | undefined, elsewhere: (step?: number) => void): StepsPlay {
  const preset = presetOf(spec, type);
  const source = useRoundSource(preset);
  const round = useMemo(() => source && roundOf(source, spec), [source, spec]);
  const { mobile } = useLayout();
  // The waves of the pulse have no instants to stop at.
  const isInPlace = mobile && preset !== 'pulse';
  const play = (step?: number): void => {
    if (!isInPlace) return elsewhere(step);
    playInPlace(step === undefined ? undefined : round?.steps[step]?.startMs);
  };
  return { spec, preset, source, round, isInPlace, play };
}

export const askSteps = (): void => useTimeline.getState().ask({ want: 'steps' });

/** Leaves only the head of the sheet over the drawing, and gives it its height back unless somebody moved it meanwhile. */
export function lowSheet(): () => void {
  const ui = useUi.getState();
  const { sheet } = ui;
  if (!layoutOf(ui).mobile || sheet === 'peek') return () => undefined;
  ui.setSheet('peek');
  return () => useUi.getState().sheet === 'peek' && ui.setSheet(sheet);
}

/** Plays the steps in the drawing that is being edited, and leaves it as it was at the end. */
export function useInPlace({ spec, preset, round }: Pick<StepsPlay, 'spec' | 'preset' | 'round'>, onEnd?: () => void): void {
  const loop = spec.loop !== false;
  const totalMs = round?.totalMs ?? 0;
  const { error, isReady } = useSceneStage(preset, totalMs, loop);
  usePlayhead(totalMs, loop, isReady);
  const playing = useTimeline((s) => s.playing);
  useEffect(() => (playing ? lowSheet() : undefined), [playing]);
  useEffect(() => {
    if (error === undefined) return;
    useUi.getState().notify(error, 'bad');
    useTimeline.getState().leave();
  }, [error]);

  const end = useRef(onEnd);
  end.current = onEnd;
  useEffect(
    () =>
      useTimeline.subscribe((s, prev) => {
        if (!prev.playing || s.playing || s.atMs !== totalMs) return;
        s.leave();
        end.current?.();
      }),
    [totalMs],
  );
}
