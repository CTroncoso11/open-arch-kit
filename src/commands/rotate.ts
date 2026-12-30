import { z } from 'zod';
import { normalizeAngle } from 'oak-format/engine/geometry-rotation.js';
import { findNode, findShape, graphKind, isLocked, objectAt, patchNode, patchShape, pinAll, shapeKind, type JsonObject } from '../model/index.js';
import { patchAt } from 'oak-format/engine/model/path.js';
import { isPiece } from '../model/pieces.js';
import { commandsTexts } from '../i18n/commands.js';
import { isRefusal, resolveRefs, selectionOf, targetRef, type Refusal, type Target } from './refs.js';
import { RefListSchema } from './schemas.js';
import { defineCommand, edited, refuse } from './types.js';

type Turnable = Extract<Target, { kind: 'node' | 'shape' | 'part' }>;

const isTurnable = (doc: JsonObject, t: Target): t is Turnable => {
  if (t.kind === 'node') return true;
  if (t.kind === 'part') return isPiece(doc, t.path);
  const shape = t.kind === 'shape' ? findShape(doc, t.id) : undefined;
  return shape !== undefined && shapeKind(shape) !== 'arrow';
};

function turnables(doc: JsonObject, targets: readonly Target[]): Turnable[] | Refusal {
  const fixed = targets.filter((t) => !isTurnable(doc, t));
  if (fixed.length > 0) return { refused: commandsTexts().rotate.notTurnable(fixed.map((t) => targetRef(doc, t)).join(', ')) };
  return targets.filter((t) => isTurnable(doc, t));
}

function turnOf(doc: JsonObject, t: Turnable): number | undefined {
  const obj = t.kind === 'node' ? findNode(doc, t.id) : t.kind === 'shape' ? findShape(doc, t.id) : objectAt(doc, t.path);
  return typeof obj?.rotate === 'number' ? obj.rotate : undefined;
}

export const rotateCommand = defineCommand({
  name: 'rotate',
  title: 'Girar',
  description:
    'Gira nodos, piezas de los demás diagramas (participantes, notas, tareas…) y formas libres, en grados y en el sentido del reloj, cada uno sobre su propio centro. Con angle: giro final (0 lo quita). Con by: suma al giro que ya tiene (negativo = al revés). La posición y el tamaño guardados no cambian, y el resto del dibujo se queda donde está. Los nodos bloqueados no se giran. Las flechas, mensajes, zonas, carriles, namespaces y estados compuestos no se giran.',
  args: z.object({
    ids: RefListSchema,
    angle: z.number().optional().describe('Giro final en grados, p. ej. 45. 0 lo quita.'),
    by: z.number().optional().describe('Grados que se suman al giro actual, p. ej. 90 o -15.'),
  }),
  scope: 'diagram',
  needs: { boxes: true },
  run(doc, { ids, angle, by }, ctx) {
    const t = commandsTexts().rotate;
    if ((angle === undefined) === (by === undefined)) return refuse(`rotate: ${t.oneMode}`);
    const targets = resolveRefs(doc, ids);
    if (isRefusal(targets)) return refuse(`rotate: ${targets.refused}`);
    const list = turnables(doc, targets);
    if (isRefusal(list)) return refuse(`rotate: ${list.refused}`);
    const locked = list.filter((item) => item.kind === 'node' && isLocked(doc, item.id));
    const free = list.filter((item) => !locked.includes(item));
    let next = doc;
    for (const item of free) {
      const turned = normalizeAngle(angle ?? (turnOf(doc, item) ?? 0) + (by ?? 0));
      const rotate = turned === 0 ? undefined : turned;
      if (rotate === turnOf(doc, item)) continue;
      // Without the pins, a drawing laid out by itself would move everything to the new room of the node.
      if (item.kind === 'node') next = patchNode(graphKind(next) ? pinAll(next, ctx.boxes) : next, item.id, { rotate });
      else next = item.kind === 'shape' ? patchShape(next, item.id, { rotate }) : patchAt(next, item.path, { rotate });
    }
    const held = locked.length > 0 ? t.held(locked.map((item) => targetRef(doc, item)).join(', ')) : '';
    return edited(doc, next, free.map((item) => targetRef(doc, item)), `${t.rotated(ids.join(', '))}${held}`, selectionOf(list));
  },
});

export const ROTATE_COMMANDS = [rotateCommand];
