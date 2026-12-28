import { collabTexts } from '../../../../src/i18n/collab.ts';

export interface QuickAction {
  label: string;
  prompt: string;
  /** Sends at once; otherwise the prompt is placed in the box for the user to complete. */
  run: boolean;
}

const t = collabTexts().quickActions;

export const QUICK_ACTIONS: readonly QuickAction[] = [
  { label: t.create, prompt: t.createPrompt, run: false },
  { label: t.errorSteps, prompt: t.errorStepsPrompt, run: true },
  { label: t.animate, prompt: t.animatePrompt, run: true },
  { label: t.tidy, prompt: t.tidyPrompt, run: true },
  { label: t.explain, prompt: t.explainPrompt, run: true },
  { label: t.translate, prompt: t.translatePrompt, run: false },
];
