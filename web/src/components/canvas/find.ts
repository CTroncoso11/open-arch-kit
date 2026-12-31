import type { Box, Json, JsonObject } from 'oak-format/engine/model/model.js';
import { findLane, findNode, findZone } from 'oak-format/engine/model/ops.js';
import { objectAt } from 'oak-format/engine/model/path.js';
import { findShape } from 'oak-format/engine/model/shapes.js';
import { ROW_CLASS } from 'oak-format/engine/render/boxes.js';
import { idOf } from './dom';
import { seenBox } from './turn';
import type { Selection } from '../../store/selected';
import { CLS, SEL } from './svg-names';

export interface FindHit {
  selection: Selection;
  box: Box;
}

const GROUPS = `${SEL.node}:not(.${ROW_CLASS}), ${SEL.zone}, ${SEL.lane}, ${SEL.shape}`;
const TEXT_FIELDS = ['title', 'label', 'name', 'text', 'sub', 'stereotype', 'message', 'note'] as const;

export const normalize = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

type GroupKind = 'node' | 'zone' | 'lane' | 'shape';

function kindOf(el: Element): GroupKind {
  if (el.classList.contains(CLS.shape)) return 'shape';
  if (el.classList.contains(CLS.zone)) return 'zone';
  if (el.classList.contains(CLS.lane)) return 'lane';
  return 'node';
}

function specOf(doc: JsonObject, kind: GroupKind, el: Element, id: string): JsonObject | undefined {
  if (kind === 'shape') return findShape(doc, id);
  if (el.hasAttribute('data-path')) return objectAt(doc, id);
  if (kind === 'zone') return findZone(doc, id);
  if (kind === 'lane') return findLane(doc, id);
  return findNode(doc, id);
}

/** Text drawn by the group itself, not by the groups nested in it (a zone does not match its nodes' labels). */
const ownText = (el: Element): string[] =>
  [...el.querySelectorAll('text')].filter((t) => t.closest(GROUPS) === el).map((t) => t.textContent ?? '');

const fields = (obj: JsonObject | undefined): string[] =>
  obj ? TEXT_FIELDS.map((k) => obj[k]).filter((v: Json | undefined): v is string => typeof v === 'string') : [];

function selectionOf(kind: GroupKind, id: string): Selection {
  if (kind === 'zone' || kind === 'lane') return { kind, id };
  return { kind, ids: [id] };
}

/** Elements of the drawing whose id, labels or shape text contain `query` (accents and case ignored), in drawing order. */
export function findInCanvas(svg: SVGSVGElement, doc: JsonObject | undefined, query: string): FindHit[] {
  const q = normalize(query.trim());
  if (q === '') return [];
  return [...svg.querySelectorAll(GROUPS)]
    .filter((el) => !el.closest(`.${CLS.overlay}`) && (el.hasAttribute('data-id') || el.hasAttribute('data-path')))
    .flatMap((el) => {
      const id = idOf(el);
      const kind = kindOf(el);
      const hay = [id, el.getAttribute('data-id') ?? '', ...ownText(el), ...fields(doc && specOf(doc, kind, el, id))];
      return hay.some((s) => normalize(s).includes(q)) ? [{ selection: selectionOf(kind, id), box: seenBox(el) }] : [];
    });
}
