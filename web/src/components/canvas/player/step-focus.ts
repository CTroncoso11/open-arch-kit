import type { CaseDatum } from 'oak-format/engine/model/data/case-data.js';
import type { AnimateStep } from 'oak-format/engine/motion/types.js';
import { canvasTexts } from '../../../../../src/i18n/canvas.ts';
import { useSelection } from '../../../store/selection';
import { useWorkspace } from '../../../store/workspace';
import { asDrawn } from '../../inspector/refs';
import { activeCanvas } from '../registry';
import { markAsStep } from './outline-only';
import { elementNamer, selectionOfStep, stepNames, stepTitle, type StepName } from './step-elements';
import { cellText, type Pieces } from './usePieces';

export interface NamedStep {
  title: string;
  names: StepName[];
  /** Its text, as the drawing shows it. */
  label: string | undefined;
}

/** The ends of the first packet of a step that shows nothing else. */
function tripName({ label, actions = [] }: AnimateStep, names: Pieces['names']): StepName[] {
  const send = label ? undefined : actions.find((action) => action.do === 'send');
  const [from, next] = send?.path ?? [];
  const last = send?.path.at(-1);
  // A packet that comes back is named by where it went.
  const to = last === from ? next : last;
  if (from === undefined || to === undefined) return [];
  return [{ text: names.target({ from, to }), missing: !names.exists(from) || !names.exists(to) }];
}

/** Names a step by what it holds in the drawing, else by where its packet goes. */
export function useStepNamer({ doc, names: pieces, definitions: { values } }: Pick<Pieces, 'doc' | 'names' | 'definitions'>): (step: AnimateStep, at: number) => NamedStep {
  const vocab = useWorkspace((s) => s.vocab);
  const nameOf = elementNamer(doc, vocab, activeCanvas()?.svg(), values);
  return (written, at) => {
    const step = written.label === undefined ? written : { ...written, label: asDrawn(written.label, values) };
    const own = stepNames(step, nameOf);
    const names = own.length > 0 ? own : tripName(step, pieces);
    return { names, label: step.label, title: stepTitle(step, at + 1, names) };
  };
}

/** What a step does to the data of its case: `stock: 3 a 2`. */
export function dataTurns(data: readonly CaseDatum[], step: number): string[] {
  const { becomes } = canvasTexts().player;
  return data.flatMap(({ name, value, changes }) =>
    changes.flatMap((change, i) => (change.step === step ? [becomes(name, cellText(i === 0 ? value : (changes[i - 1]?.to ?? null)), cellText(change.to))] : [])),
  );
}

/** Selects in the drawing what a step holds, and brings it into sight. */
export function showStep(step: AnimateStep | undefined): void {
  if (!step?.ids?.length) return useSelection.getState().clear();
  const canvas = activeCanvas();
  const next = selectionOfStep(step, canvas?.svg());
  useSelection.getState().select(markAsStep(next));
  if (next.kind === 'node') canvas?.follow?.(next.ids);
}
