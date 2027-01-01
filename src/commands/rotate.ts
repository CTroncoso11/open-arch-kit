import { z } from 'zod';
import { normalizeAngle } from 'oak-format/engine/geometry-rotation.js';
import { findNode, findShape, graphKind, lockTest, objectAt, patchElements, pinAll, shapeKind, type JsonObject, type Patch } from '../model/index.js';
import { pieceRoles } from 'oak-format/engine/model/look/pieces.js';
import { commandsTexts } from '../i18n/commands.js';
import { isRefusal, resolveRefs, selectionOf, targetRef, type Refusal, type Target } from './refs.js';
import { RefListSchema } from './schemas.js';
import { defineCommand, edited, refuse } from './types.js';

type Turnable = Extract<Target, { kind: 'node' | 'shape' | 'part' }>;

function turnables(doc: JsonObject, targets: readonly Target[]): Turnable[] | Refusal {
  const roles = pieceRoles(doc);
  const isTurnable = (t: Target): t is Turnable => {
    if (t.kind === 'node') return true;
    if (t.kind === 'part') return roles.get(t.path) === 'piece';
    const shape = t.kind === 'shape' ? findShape(doc, t.id) : undefined;
    return shape !== undefined && shapeKind(shape) !== 'arrow';
  };
  const fixed = targets.filter((t) => !isTurnable(t));
  if (fixed.length > 0) return { refused: commandsTexts().rotate.notTurnable(fixed.map((t) => targetRef(doc, t)).join(', ')) };
  return targets.filter(isTurnable);
}

function turnOf(doc: JsonObject, t: Turnable): number | undefined {
  const obj = t.kind === 'node' ? findNode(doc, t.id) : t.kind === 'shape' ? findShape(doc, t.id) : objectAt(doc, t.path);
  return typeof obj?.rotate === 'number' ? obj.rotate : undefined;
}

export const rotateCommand = defineCommand({
  name: 'rotate',
  title: 'Rotate',
  description:
    'Rotates nodes, pieces of the other diagrams (participants, notes, tasks…) and free shapes, in degrees and clockwise, each one around its own center. With angle: final rotation (0 removes it). With by: adds to the rotation it already has (negative = the other way). The saved position and size do not change, and the rest of the drawing stays where it is. Locked nodes are not rotated. Arrows, messages, zones, lanes, namespaces and composite states are not rotated.',
  args: z.object({
    ids: RefListSchema,
    angle: z.number().optional().describe('Final rotation in degrees, e.g. 45. 0 removes it.'),
    by: z.number().optional().describe('Degrees added to the current rotation, e.g. 90 or -15.'),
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
    const isHeld = lockTest(doc);
    const [locked, free]: [Turnable[], Turnable[]] = [[], []];
    for (const item of list) (item.kind === 'node' && isHeld(item.id) ? locked : free).push(item);
    const patches: { ref: Turnable; patch: Patch }[] = [];
    for (const item of free) {
      const turned = normalizeAngle(angle ?? (turnOf(doc, item) ?? 0) + (by ?? 0));
      const rotate = turned === 0 ? undefined : turned;
      if (rotate !== turnOf(doc, item)) patches.push({ ref: item, patch: { rotate } });
    }
    // Without the pins, a drawing laid out by itself would move everything to the new room of the node.
    const isPinned = graphKind(doc) !== undefined && patches.some(({ ref }) => ref.kind === 'node');
    const next = patchElements(isPinned ? pinAll(doc, ctx.boxes) : doc, patches);
    const held = locked.length > 0 ? t.held(locked.map((item) => targetRef(doc, item)).join(', ')) : '';
    return edited(doc, next, free.map((item) => targetRef(doc, item)), `${t.rotated(ids.join(', '))}${held}`, selectionOf(list));
  },
});

export const ROTATE_COMMANDS = [rotateCommand];
