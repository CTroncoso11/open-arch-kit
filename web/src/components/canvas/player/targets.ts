import type { Vocab } from '../../../api/schemas';
import { animationTexts } from 'oak-format/engine/i18n/animation.js';
import { endsKey } from 'oak-format/engine/model/data/endpoint-names.js';
import { isGraphKind } from 'oak-format/engine/model/graph.js';
import type { ActionKind } from 'oak-format/engine/model/kinds.js';
import { SEND_LEGS_MAX } from 'oak-format/engine/model/limits.js';
import { edgeAt } from 'oak-format/engine/model/ops.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import type { Action, ActionTarget } from 'oak-format/engine/model/scene/data.js';
import { pieceIndex, type PieceIndex } from 'oak-format/engine/model/scene/targets.js';
import type { SelectOption } from '../../ui/Select';
import { asDrawn, refNamer, refOption, type Values } from '../../inspector/refs';
import { shape } from '../dom';
import { clearLayer } from '../overlay';
import { refElements } from '../presence-layer';
import { traceOutline } from '../trace';
import { type Selection, selectionParts } from '../../../store/selected';
import { CLS, SEL } from '../svg-names';

/* The pieces that the actions name: from the selection of the canvas, by their names, and outlined on the drawing. */

const texts = animationTexts();

/** What a pick on the canvas gives: the ids of a way, one piece or several. */
export type PickWant = 'way' | 'one' | 'many' | 'text' | 'box';

const WANTS: Readonly<Partial<Record<ActionKind, PickWant>>> = { send: 'way', show: 'many', hide: 'many', count: 'text', write: 'text', camera: 'box' };
export const wantOf = (kind: ActionKind): PickWant => WANTS[kind] ?? 'one';

/** Whether a piece answers a question: a connection has no text, and the view goes to a piece that has a place. */
export function fits(want: PickWant, target: ActionTarget, index: PieceIndex): boolean {
  if (want !== 'text' && want !== 'box') return true;
  const found = typeof target === 'string' ? index.piece(target) : undefined;
  if (!found) return false;
  return want === 'box' || (found.role !== 'zone' && !found.path.includes('endpoints') && found.element.kind !== 'chart');
}

export interface Line {
  from: string;
  to: string;
}

/** What the connections of those places join. Two between the same boxes have the same name. */
export function linesOf(doc: JsonObject, edges: readonly number[]): Line[] {
  const lines = edges.flatMap((at): Line[] => {
    const { from, to } = edgeAt(doc, at) ?? {};
    return typeof from === 'string' && typeof to === 'string' ? [{ from, to }] : [];
  });
  return [...new Map(lines.toReversed().map((line) => [endsKey(line.from, line.to), line])).values()].toReversed();
}

/** The pieces of a selection that an action can name. */
export function targetsOf(doc: JsonObject, sel: Selection, index: PieceIndex = pieceIndex(doc)): ActionTarget[] {
  const { nodes, zones, shapes, edges } = selectionParts(sel);
  const ids = sel.kind === 'lane' ? [sel.id] : [...nodes, ...zones, ...shapes];
  return [...ids.filter((id) => index.piece(id) !== undefined), ...linesOf(doc, edges).filter(({ from, to }) => index.edge(from, to))];
}

type WayProblem = { from: string; to: string };

/** The way with one more target at its end; what is wrong with it when there is no connection to go there. */
export function wayWith(way: readonly string[], target: ActionTarget, index: PieceIndex): readonly string[] | WayProblem {
  const next = typeof target === 'string' ? [target] : way.at(-1) === target.to ? [target.from] : way.at(-1) === target.from ? [target.to] : [target.from, target.to];
  let out = way;
  for (const id of next) {
    const from = out.at(-1);
    if (from !== undefined && !index.edge(from, id)) return { from, to: id };
    out = [...out, id];
  }
  return out.slice(0, SEND_LEGS_MAX + 1);
}

/** The way that a selection is: a connection, or boxes that are joined in the order in which they were chosen. */
export function wayOf(targets: readonly ActionTarget[], index: PieceIndex): readonly string[] | undefined {
  const [only] = targets;
  if (only !== undefined && typeof only !== 'string') return targets.length === 1 ? [only.from, only.to] : undefined;
  const way = targets.reduce<readonly string[] | undefined>((so, target) => {
    const next = so && wayWith(so, target, index);
    return Array.isArray(next) ? next : undefined;
  }, []);
  return way && way.length > 1 ? way : undefined;
}

const isSame = (a: ActionTarget, b: ActionTarget): boolean => (typeof a === 'string' || typeof b === 'string' ? a === b : a.from === b.from && a.to === b.to);

/** Adds a piece to a list, or takes it out when it is there. */
export const toggled = (list: readonly ActionTarget[], target: ActionTarget): ActionTarget[] => (list.some((t) => isSame(t, target)) ? list.filter((t) => !isSame(t, target)) : [...list, target]);

/** The pieces that an action names. */
export function namedBy(action: Action): readonly ActionTarget[] {
  switch (action.do) {
    case 'send':
      return action.path.slice(1).map((to, i) => ({ from: action.path[i] ?? to, to }));
    case 'show':
    case 'hide':
      return action.on;
    case 'camera':
      return action.to === undefined ? [] : [action.to];
    case 'insert':
    case 'update':
    case 'delete':
    case 'select':
    case 'data':
    case 'value':
      return [];
    default:
      return [action.on];
  }
}

type Piece = NonNullable<ReturnType<PieceIndex['piece']>>;

export interface PieceNames {
  /** The name of an id as the diagram shows it, or that it does not exist. */
  piece: (id: string) => string;
  target: (target: ActionTarget) => string;
  exists: (target: ActionTarget) => boolean;
}

const written = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined);

export function pieceNames(doc: JsonObject, vocab: Vocab | undefined, index: PieceIndex = pieceIndex(doc), values?: Values): PieceNames {
  const searched = refNamer(doc, vocab, values);
  const isGraph = isGraphKind(typeof doc.type === 'string' ? doc.type : undefined);
  /** `searched` walks the diagram for each id; the index has the boxes and the groups of a graph at hand. */
  const known = (id: string, { role, element, path }: Piece): string | undefined => {
    if (!isGraph || (role !== 'node' && role !== 'zone') || path.includes('endpoints')) return searched(id);
    const name = written(element.label) ?? written(element.title) ?? written(element.name) ?? vocab?.tech.find(({ key }) => key === element.tech)?.title;
    return name === undefined ? searched(id) : asDrawn(name, values);
  };
  const piece = (id: string): string => {
    const found = index.piece(id);
    return found ? (known(id, found) ?? asDrawn(written(found.element.label) ?? written(found.element.title) ?? written(found.element.text) ?? id, values)) : texts.panel.missing(id);
  };
  return {
    piece,
    target: (target) => (typeof target === 'string' ? piece(target) : texts.panel.link(piece(target.from), piece(target.to))),
    exists: (target) => index.of(target) !== undefined,
  };
}

/** The value of an option of a list for a piece; `targetOf` reads it back. */
const keyOf = (target: ActionTarget): string => JSON.stringify(target);

/** Every piece as an option of a list, for who does not pick on the canvas. */
export function pieceOptions(doc: JsonObject, index: PieceIndex, names: PieceNames, edges = true): SelectOption[] {
  const lines = edges ? connectionsOf(doc, index) : [];
  return [...index.ids.map((id) => ({ ...refOption(id, names.piece(id)), value: keyOf(id) })), ...lines.map((target) => ({ value: keyOf(target), label: names.target(target) }))];
}

function connectionsOf(doc: JsonObject, index: PieceIndex): ActionTarget[] {
  const out = new Map<string, ActionTarget>();
  for (let i = 0, edge = edgeAt(doc, i); edge; edge = edgeAt(doc, ++i)) {
    const { from, to } = edge;
    if (typeof from !== 'string' || typeof to !== 'string' || !index.edge(from, to)) continue;
    if (!out.has(endsKey(from, to))) out.set(endsKey(from, to), { from, to });
  }
  return [...out.values()];
}

/** Where a packet can go on from `id`, in the direction of the connections first. */
export function nextStops(doc: JsonObject, index: PieceIndex, id: string): string[] {
  const lines = connectionsOf(doc, index).flatMap((t) => (typeof t === 'string' ? [] : [t]));
  return [...new Set([...lines.filter((t) => t.from === id).map((t) => t.to), ...lines.filter((t) => t.to === id).map((t) => t.from)])];
}

export function targetOf(key: string): ActionTarget {
  const read: unknown = JSON.parse(key);
  if (typeof read === 'string') return read;
  const { from, to } = Object(read) as { from?: unknown; to?: unknown };
  return { from: String(from), to: String(to) };
}

/** Outlines pieces on the canvas. */
export function outlineTargets(svg: SVGSVGElement, targets: readonly ActionTarget[], index: PieceIndex): void {
  const l = clearLayer(svg, 'drop');
  for (const target of targets) {
    const found = index.of(target);
    if (!found) continue;
    if (typeof target === 'string') for (const el of refElements(svg, target).slice(0, 1)) traceOutline(l, svg, el, 'tgt');
    else {
      const group = `[data-index="${found.message ?? found.path.at(-1)}"]`;
      const d = svg.querySelector(`:is(${SEL.edge}, ${SEL.message})${group} path:not(.${CLS.hit})`)?.getAttribute('d');
      if (d) shape(l, 'path', { d, class: 'tgt' });
    }
  }
}
