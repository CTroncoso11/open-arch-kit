import { NO_USAGE, type Usage } from '../../../src/assist/chat.ts';
import type { AskEvent, StepKind } from '../../../src/assist/ask.ts';

export interface AssistStep {
  id: number;
  kind: StepKind;
  state: 'running' | 'done' | 'failed';
  detail?: string;
}

/** What a request has done until now. */
export interface Progress {
  steps: readonly AssistStep[];
  said: string;
  usage: Usage;
}

const NONE: Progress = { steps: [], said: '', usage: NO_USAGE };

const withStep = (steps: readonly AssistStep[], step: AssistStep): AssistStep[] =>
  steps.some(({ id }) => id === step.id) ? steps.map((s) => (s.id === step.id ? { ...s, ...step } : s)) : [...steps, step];

function after(progress: Progress, event: AskEvent): Progress {
  switch (event.type) {
    case 'said':
      return { ...progress, said: progress.said + event.piece };
    case 'unsaid':
      return { ...progress, said: '' };
    case 'step': {
      const { type: _, ...step } = event;
      return { ...progress, steps: withStep(progress.steps, step) };
    }
    case 'usage':
      return { ...progress, usage: event.usage };
  }
}

export interface ProgressFeed {
  take: (event: AskEvent) => void;
  /** Shows nothing more, and gives what there was. */
  end: () => Progress;
}

/** Gathers the events of a request, and shows them at most once in each frame: a model writes many pieces in one. */
export function progressFeed(show: (progress: Progress) => void): ProgressFeed {
  let progress = NONE;
  let frame: number | undefined;
  let isOver = false;
  return {
    take(event) {
      if (isOver) return;
      progress = after(progress, event);
      frame ??= requestAnimationFrame(() => {
        frame = undefined;
        show(progress);
      });
    },
    end() {
      isOver = true;
      if (frame !== undefined) cancelAnimationFrame(frame);
      return progress;
    },
  };
}
