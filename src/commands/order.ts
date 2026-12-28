import { z } from 'zod';
import { allDocIds, applyStack, findShape, selectionOfParts } from '../model/index.js';
import { STACK_COMMANDS, stackChanges, stackEntriesOf, stackedOrder, type StackCommand } from 'oak-format/engine/stacking.js';
import { defineCommand, noChange, refuse } from './types.js';
import { commandsTexts } from '../i18n/commands.js';

const oneStep = (to: StackCommand): boolean => to === 'forward' || to === 'backward';

export const orderCommand = defineCommand({
  name: 'order',
  title: 'Orden de capas',
  description:
    'Cambia qué elemento se pinta encima de cuál, igual que en el editor (traer al frente, enviar al fondo, subir o bajar un nivel), sin que calcules z. Vale para nodos, entidades, clases, estados y formas libres, que comparten una sola pila. to: front (al frente) y back (al fondo) aceptan varios ids y conservan su orden relativo; forward (un nivel arriba) y backward (un nivel abajo) exigen exactamente un id. Solo escribe los z que cambian (z 0 se quita) y no escribe nada si ya están ahí. Un solo paso deshacible.',
  args: z.object({
    ids: z.array(z.string().min(1)).min(1).describe('Ids de nodos o formas libres a mover.'),
    to: z.enum(STACK_COMMANDS).describe('front, back, forward o backward.'),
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
