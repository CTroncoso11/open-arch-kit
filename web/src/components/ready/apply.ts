import { drawingOf } from '../../../../src/commands/index.ts';
import { readyPanelTexts } from '../../../../src/i18n/ready-panel.ts';
import { runUi } from '../../commands/run';
import { useCanvas } from '../../store/canvas';
import { currentDoc, currentFileDoc, useDoc } from '../../store/doc';
import { useUi } from '../../store/ui';
import { casesOf } from '../cases/case-edit';
import { argsFor, planOf, problemOf, rolesIn, type ReadyChoice, type ReadyItem, type ReadyPlace } from './pieces';

/** Writes a ready piece as one undo step. `lines`: how many connections it adds, which leave each box where it is drawn. */
export const applyReady = (item: ReadyItem, choice: ReadyChoice, place: ReadyPlace, lines: number): boolean =>
  runUi('ready_apply', { ...argsFor(item, choice), mode: place, connect: true, ...(place === 'scenario' ? { title: item.name, scenario: item.id } : {}) }, { keepSelection: true, pin: lines > 0 }).changed;

/** Adds a ready case to the diagram, with its boxes guessed. Gives its id, or nothing when it could not, and it said why. */
export function addReadyCase(item: ReadyItem): string | undefined {
  const t = readyPanelTexts();
  const { notify } = useUi.getState();
  const { file, page } = useDoc.getState();
  const content = currentFileDoc();
  const doc = currentDoc();
  if (!file || !content || !doc) return undefined;
  const boxes = useCanvas.getState().nodeBoxes;
  const drawing = drawingOf(doc, boxes);
  const choice: ReadyChoice = { roles: rolesIn(drawing, item, {}), targets: [], knob: undefined, order: 'flechas' };
  const why = problemOf(item, drawing, choice);
  const plan = drawing.pieces.length === 0 ? { source: undefined, problem: why, lines: [] } : planOf(file, content, page, argsFor(item, choice), boxes, why);
  if (!plan.source) {
    notify(plan.problem ?? t.notHere, 'bad');
    return undefined;
  }
  if (!applyReady(item, choice, 'scenario', plan.lines.length)) return undefined;
  if (plan.lines.length > 0) notify(t.addedLinks(item.name, plan.lines.length), 'info');
  return casesOf(currentDoc()).at(-1)?.id;
}
