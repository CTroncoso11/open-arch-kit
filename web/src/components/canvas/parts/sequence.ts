import type { Box, Point } from 'oak-format/engine/model/model.js';
import { splitPath } from 'oak-format/engine/model/path.js';
import { selfLabel } from 'oak-format/engine/render/sequence-label.js';
import { runUi } from '../../../commands/run';
import { isParticipantPath, reorderParticipant } from '../../../spec/parts/sequence';
import { boxOf, groups, idOf } from '../dom';
import { labelTexts, pieceTexts } from '../inplace';
import { drawInsert } from '../overlay';
import { editParts } from '../part-actions';
import { placeIn } from '../turn';
import { Lift, slotAmong } from './drag';
import type { PartDrag, PartGesture, PartPress } from './types';
import { CLS } from '../svg-names';

const GAP = 8;

function insertX(boxes: readonly Box[], slot: number): number {
  const prev = boxes[slot - 1];
  const next = boxes[slot];
  if (prev && next) return (prev.x + prev.w + next.x) / 2;
  if (next) return next.x - GAP;
  return prev ? prev.x + prev.w + GAP : 0;
}

function bottomOf(svg: SVGSVGElement, boxes: readonly Box[]): number {
  const [, y, , h] = (svg.getAttribute('viewBox') ?? '').trim().split(/\s+/).map(Number);
  const heads = Math.max(...boxes.map((b) => b.y + b.h));
  return y !== undefined && h !== undefined && Number.isFinite(y + h) ? Math.max(heads, y + h) : heads;
}

/** Participant head boxes, in list order. */
function headBoxes(svg: SVGSVGElement): Box[] {
  return groups(svg, CLS.node)
    .filter((g) => isParticipantPath(idOf(g)))
    .sort((a, b) => (splitPath(idOf(a))?.index ?? 0) - (splitPath(idOf(b))?.index ?? 0))
    .map(boxOf);
}

const centresOf = (boxes: readonly Box[]): number[] => boxes.map((b) => b.x + b.w / 2);

const LABEL = 'label';
const LABEL_PARTS = 'text:not(.sq-num-t), .edge-bg';
/** Let go this near its usual place, a label goes back to it. */
const SNAP = 4;
const SELF_SNAP = 0.05;

const clamp = (v: number): number => Math.min(1, Math.max(0, v));
const round = (v: number): number => Math.round(v * 100) / 100;

/** The two ends of the line of a message, and whether it comes back: only that one has more than one level part. */
function wayOf(message: SVGGElement): { x1: number; x2: number; y: number; isSelf: boolean } | undefined {
  const d = message.querySelector(`path.${CLS.hit}`)?.getAttribute('d') ?? '';
  const start = /^M(-?[\d.]+) (-?[\d.]+)/.exec(d);
  const xs = [...d.matchAll(/[HL](-?[\d.]+)/g)].map((m) => Number(m[1]));
  const last = xs.at(-1);
  if (!start || last === undefined) return undefined;
  return { x1: Number(start[1]), x2: last, y: Number(start[2]), isSelf: xs.length > 1 };
}

/** The label of a message goes along its line, or around it when the message comes back to who sends it. */
function labelDrag(press: PartPress): PartDrag | undefined {
  const message = press.group.querySelector<SVGGElement>('.sq-msg');
  const way = message && wayOf(message);
  if (!message || !way) return undefined;
  const parts = [...message.querySelectorAll<SVGElement>(LABEL_PARTS)];
  const texts = parts.filter((el) => el.localName === 'text');
  const first = texts[0];
  if (!first) return undefined;
  const from = { x: Number(first.getAttribute('x')), y: Number(first.getAttribute('y')) };
  const was = parts.map((el) => el.getAttribute('transform'));
  const last = Number(texts.at(-1)?.getAttribute('y')) - from.y;
  const spots = { over: selfLabel(0, way.x1, way.y, last), under: selfLabel(1, way.x1, way.y, last) };
  const length = way.x2 - way.x1;
  let at: number | null | undefined;
  const reset = (): void => {
    parts.forEach((el, i) => {
      const old = was[i];
      if (old) el.setAttribute('transform', old);
      else el.removeAttribute('transform');
    });
  };
  return {
    move(p) {
      const to = { x: from.x + p.x - press.p0.x, y: from.y + p.y - press.p0.y };
      let shift: Point;
      if (way.isSelf) {
        const share = clamp((to.y - spots.over.y) / (spots.under.y - spots.over.y));
        const spot = selfLabel(share, way.x1, way.y, last);
        at = share < SELF_SNAP ? null : round(share);
        shift = { x: spot.x - from.x, y: spot.y - from.y };
      } else {
        if (length === 0) return;
        const isMiddle = Math.abs(to.x - (way.x1 + way.x2) / 2) < SNAP;
        const share = isMiddle ? 0.5 : clamp((to.x - way.x1) / length);
        at = isMiddle ? null : round(share);
        shift = { x: way.x1 + length * share - from.x, y: 0 };
      }
      parts.forEach((el, i) => {
        el.setAttribute('transform', [was[i], `translate(${shift.x} ${shift.y})`].filter(Boolean).join(' '));
      });
    },
    finish: () => at !== undefined && runUi('style', { ids: [press.path], labelAt: at }, { keepSelection: true }).changed,
    restore: reset,
  };
}

/** Drag a participant head sideways to move its column (with its lifeline) to another slot. */
export const sequenceGesture: PartGesture = {
  grip: (group, target) => (isParticipantPath(idOf(group)) ? '' : target.closest('.sq-msg') && target.closest(LABEL_PARTS) ? LABEL : undefined),
  start(svg, press) {
    if (press.grip === LABEL) return labelDrag(press);
    const from = splitPath(press.path)?.index;
    if (from === undefined) return undefined;
    const boxes = headBoxes(svg);
    const centres = centresOf(boxes);
    const top = Math.min(...boxes.map((b) => b.y));
    const bottom = bottomOf(svg, boxes);
    const life = svg.querySelector<SVGGElement>(`g.sq-life[data-life="${press.path}"]`);
    // A head that its look takes elsewhere still changes columns from the one that it has.
    const { toStored } = placeIn(press.group);
    const lift = new Lift(svg, life ? [press.group, life] : [press.group]);
    let slot: number | undefined;
    return {
      move(p) {
        lift.shift(p.x - press.p0.x, 0);
        const at = slotAmong(centres, toStored(p).x);
        slot = at === from || at === from + 1 ? undefined : at;
        const x = slot === undefined ? undefined : insertX(boxes, slot);
        drawInsert(svg, x === undefined ? undefined : { x1: x, y1: top, x2: x, y2: bottom });
      },
      finish() {
        drawInsert(svg, undefined);
        lift.drop();
        const to = slot;
        return to !== undefined && editParts((doc) => reorderParticipant(doc, press.path, to));
      },
      restore() {
        drawInsert(svg, undefined);
        lift.restore();
      },
    };
  },
  // A condition is drawn between brackets.
  textsOf: (svg, path, text) => labelTexts(pieceTexts(svg, path), text === '' || isParticipantPath(path) ? text : `[${text}]`),
  placeDrop(svg, p, made) {
    const path = made.paths[0];
    const added = path !== undefined && isParticipantPath(path) ? splitPath(path)?.index : undefined;
    if (path === undefined || added === undefined) return undefined;
    const slot = slotAmong(centresOf(headBoxes(svg)), p.x);
    return reorderParticipant(made.doc, path, slot < added ? slot : slot + 1);
  },
};
