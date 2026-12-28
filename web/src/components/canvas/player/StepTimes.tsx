import type { ReactNode } from 'react';
import { casesPanelTexts } from '../../../../../src/i18n/cases-panel.ts';
import type { AnimateStep, MotionPreset } from 'oak-format/engine/motion/types.js';
import { Stepper } from '../../ui/Stepper';
import { LONGEST_MS, readSeconds } from './bars';
import { runCalls, sendAlong, type Call } from './edit-action';
import { splitOf, standsAlone, TURN_MS, withPause, withTravel, withTrips, type StepTimes as Times } from './step-times';
import { waysInto } from './step-picks';
import type { Pieces } from './usePieces';

/** Writes the times of a step; one that has no action left has no list of them. */
export const callFor = (at: number, { holdMs, actions }: Times): Call => ({ name: 'animation_edit', args: { action: 'update_step', at, holdMs, ...(actions ? { actions: actions.length > 0 ? actions : null } : {}) } });

interface TimeStepperProps {
  name: string;
  /** The mark that its part of the ribbon has. */
  mark: string;
  hint: string;
  ms: number;
  minMs: number;
  locked: boolean;
  onChange: (ms: number, isRepeat: boolean) => void;
}

function TimeStepper({ name, mark, hint, ms, minMs, locked, onChange }: TimeStepperProps): ReactNode {
  const { steps: t } = casesPanelTexts();
  return (
    <Stepper label={name} less={t.less(name)} more={t.more(name)} shown={`${readSeconds(ms)} s`} value={ms} min={minMs} max={LONGEST_MS} step={TURN_MS} disabled={locked} onChange={onChange}>
      <b className="flex items-center gap-1.5 text-[14px]">
        <span aria-hidden className={mark} />
        {name}
      </b>
      <span className="block text-[13px] text-muted">{hint}</span>
    </Stepper>
  );
}

interface StepTimesProps {
  index: number;
  steps: readonly AnimateStep[];
  preset: MotionPreset;
  title: string;
  locked: boolean;
  pieces: Pieces;
}

/** How long the packet of a step travels, and how long the step stays in sight after that. One long press is one undo step. */
export function StepTimes({ index, steps, preset, title, locked, pieces: { definitions, index: pieces } }: StepTimesProps) {
  const { steps: t } = casesPanelTexts();
  const step = steps[index];
  if (!step) return null;
  const { travelMs, pauseMs, leastPauseMs } = splitOf(step, definitions);
  const ways = travelMs === 0 && preset === 'scene' ? waysInto(steps, index, pieces) : [];
  const write = (times: Times, isRepeat: boolean, defines: readonly Call[] = []): boolean => runCalls([...defines, callFor(index, times)], isRepeat ? 'skip' : 'push');
  const setTravel = (ms: number, isRepeat: boolean): void => {
    if (travelMs > 0) return void write(withTravel(step, ms, definitions), isRepeat);
    const { defines, sends } = sendAlong(ways, definitions);
    write(withTrips(step, sends, definitions), isRepeat, defines);
  };
  return (
    <div className="flex flex-col gap-1">
      {(travelMs > 0 || ways.length > 0) && <TimeStepper name={t.travel} mark="h-[3px] w-3.5 rounded-full bg-brand" hint={t.travelHint} ms={travelMs} minMs={travelMs === 0 || standsAlone(step, definitions) ? 0 : TURN_MS} locked={locked} onChange={setTravel} />}
      <TimeStepper name={t.pause} mark="size-3 rounded-[4px] bg-ink/20" hint={step.ids?.length ? t.pauseHint(title) : t.pauseStill} ms={pauseMs} minMs={Math.min(pauseMs, leastPauseMs)} locked={locked} onChange={(ms, isRepeat) => write(withPause(step, ms, definitions), isRepeat)} />
    </div>
  );
}
