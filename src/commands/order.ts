import { z } from 'zod';
import { allDocIds, applyStack, findShape, selectionOfParts } from '../model/index.js';
import { STACK_COMMANDS, stackChanges, stackEntriesOf, stackedOrder, type StackCommand } from 'oak-format/engine/stacking.js';
import { defineCommand, noChange, refuse } from './types.js';
import { commandsTexts } from '../i18n/commands.js';

const oneStep = (to: StackCommand): boolean => to === 'forward' || to === 'backward';

const orderCommand = defineCommand({
  name: 'order',
  title: 'Layer order',
  description:
    'Changes which element is painted above which, the same as in the editor (bring to front, send to back, move up or down one level), without you computing z. Applies to nodes, entities, classes, states and free shapes, which share a single stack. to: front and back accept several ids and keep their relative order; forward (one level up) and backward (one level down) require exactly one id. Writes only the z values that change (z 0 is removed) and writes nothing if they are already there. One undoable step.',
  args: z.object({
    ids: z.array(z.string().min(1)).min(1).describe('Ids of the nodes or free shapes to move.'),
    to: z.enum(STACK_COMMANDS).describe('front, back, forward or backward.'),
  }),
  scope: 'diagram',
  run(doc, { ids, to }) {
    const t = commandsTexts().order;
    const chosen = new Set(ids);
    if (oneStep(to) && chosen.size !== 1) {
      return refuse(`order: ${t.oneElement(to, chosen.size)}`);
    }
    const entries = stackEntriesOf(doc);
    const stackable = new Set(entries.map((e) => e.id));
    const known = allDocIds(doc);
    for (const id of chosen) {
      if (stackable.has(id)) continue;
      return refuse(`order: ${known.has(id) ? t.notStackable(id, t.stackable) : t.unknown(id)}`);
    }
    const changes = stackChanges(entries, chosen, to);
    const order = stackedOrder(entries, changes);
    const paintOrder = t.paintOrder(order.join(', '));
    const picked = entries.filter((e) => chosen.has(e.id));
    const names = picked.map((e) => e.id).join(', ');
    if (changes.size === 0) {
      const already = to === 'front' || to === 'forward' ? t.alreadyOnTop : t.alreadyAtBottom;
      return { touched: [], summary: `${noChange()}${already(names, picked.length)}`, detail: paintOrder };
    }
    const shapes = picked.flatMap((e) => (findShape(doc, e.id) ? [e.id] : []));
    const zs = picked.map((e) => changes.get(e.id) ?? e.z).join(', ');
    return {
      doc: applyStack(doc, changes),
      touched: [...changes.keys()],
      summary: t.moved(names, picked.length, oneStep(to), t.where[to], zs),
      detail: paintOrder,
      selection: selectionOfParts({ nodes: picked.flatMap((e) => (findShape(doc, e.id) ? [] : [e.id])), shapes }),
    };
  },
});

export const ORDER_COMMANDS = [orderCommand];
