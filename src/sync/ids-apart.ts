import { GRAPH_KEYS, isGraphKind } from 'oak-format/engine/model/graph-keys.js';
import { sameJson } from '../model/list-pairs.js';
import { isObject, type Json, type JsonObject } from 'oak-format/engine/model/model.js';
import { retargetRefs } from 'oak-format/engine/model/follow.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import { NOT_PIECES, allDocIds } from 'oak-format/engine/model/doc-ids.js';
import { own } from './places.js';

/** The last number given to each id among the ones taken, so that many equal ids do not count from 2 each time. */
const lastGiven = new WeakMap<Set<string>, Map<string, number>>();

const freshId = (id: string, taken: Set<string>): string => {
  const given = lastGiven.get(taken) ?? new Map<string, number>();
  lastGiven.set(taken, given);
  let n = (given.get(id) ?? 1) + 1;
  while (taken.has(`${id}-${n}`)) n++;
  given.set(id, n);
  taken.add(`${id}-${n}`);
  return `${id}-${n}`;
};

/** The list `key` of `owner` after two people moved one of its things, or gave a new one the same id: one of the equal ones, and another id for the rest. */
export function withIdsApart(owner: JsonObject, key: string): JsonObject {
  const list = owner[key];
  if (!Array.isArray(list)) return owner;
  const kept = new Map<string, Json>();
  const taken = new Set(objects(list).flatMap(({ id }) => (typeof id === 'string' ? [id] : [])));
  if (taken.size === list.length) return owner;
  const healed = list.flatMap((item): Json[] => {
    if (!isObject(item) || typeof item.id !== 'string') return [item];
    const first = kept.get(item.id);
    if (first === undefined) {
      kept.set(item.id, item);
      return [item];
    }
    return sameJson(first, item) ? [] : [{ ...item, id: freshId(item.id, taken) }];
  });
  return healed.length === list.length && healed.every((item, i) => item === list[i]) ? owner : { ...owner, [key]: healed };
}

/** A shape and a piece of the diagram that two people gave the same id: the shape takes another one. */
export function withShapesApart(diagram: JsonObject): JsonObject {
  const { shapes } = diagram;
  if (!Array.isArray(shapes)) return diagram;
  const pieces = allDocIds(diagram, NOT_PIECES);
  if (!objects(shapes).some(({ id }) => typeof id === 'string' && pieces.has(id))) return diagram;
  const taken = allDocIds(diagram);
  return { ...diagram, shapes: shapes.map((shape) => (isObject(shape) && typeof shape.id === 'string' && pieces.has(shape.id) ? { ...shape, id: freshId(shape.id, taken) } : shape)) };
}

/** Lists whose ids no piece of the drawing is named by. */
const UNREFERENCED = new Set(['comments', 'scenarios', 'groups', 'traces']);

interface Renamed {
  from: string;
  to: string;
}

const byId = (list: Json | undefined): Map<string, JsonObject> =>
  new Map(Array.isArray(list) ? list.flatMap((item) => (isObject(item) && typeof item.id === 'string' ? [[item.id, item] as const] : [])) : []);

/** `next` with another id for each new thing whose id someone else gave to a different one in `live`, looking into what it holds. */
function apart(base: JsonObject, next: JsonObject, live: JsonObject, taken: Set<string>, renamed: Renamed[], box = ''): JsonObject {
  const entries = Object.entries(next).map(([key, list]): [string, Json] => {
    if (!Array.isArray(list) || key === 'pages') return [key, list];
    const before = byId(own(base, key));
    const now = byId(own(live, key));
    const items = list.map((item): Json => {
      if (!isObject(item) || typeof item.id !== 'string') return item;
      const { id } = item;
      const old = before.get(id);
      const other = now.get(id);
      const prefix = key === 'endpoints' ? `${box}.` : '';
      if (old) return apart(old, item, other ?? {}, taken, renamed, id);
      if (!other || sameJson(other, item)) return item;
      const to = freshId(id, taken);
      if (!UNREFERENCED.has(key)) renamed.push({ from: `${prefix}${id}`, to: `${prefix}${to}` });
      return { ...item, id: to };
    });
    return [key, items.every((item, i) => item === list[i]) ? list : items];
  });
  return entries.every(([key, value]) => value === next[key]) ? next : Object.fromEntries(entries);
}

/** The lines and the pinned place of a piece that took another id. */
function followPiece(diagram: JsonObject, { from, to }: Renamed): JsonObject {
  const next = { ...retargetRefs(diagram, from, to) };
  const { type, positions } = next;
  const lines = typeof type !== 'string' ? [] : isGraphKind(type) ? [GRAPH_KEYS[type].edges] : type === 'sankey' ? ['links'] : type === 'sequence' ? ['steps'] : [];
  const end = (value: Json | undefined): Json | undefined => (value === from ? to : value);
  for (const key of lines) {
    const list = next[key];
    if (Array.isArray(list)) next[key] = list.map((line) => (isObject(line) && (line.from === from || line.to === from) ? { ...line, from: end(line.from) ?? '', to: end(line.to) ?? '' } : line));
  }
  if (isObject(positions) && Object.hasOwn(positions, from)) next.positions = Object.fromEntries(Object.entries(positions).map(([id, at]) => [id === from ? to : id, at]));
  return next;
}

function diagramApart(base: JsonObject, next: JsonObject, live: JsonObject): JsonObject {
  const renamed: Renamed[] = [];
  const taken = new Set([base, next, live].flatMap((doc) => [...allDocIds(doc)]));
  return renamed.reduce(followPiece, apart(base, next, live, taken, renamed));
}

/**
 * What someone who saw `base` writes as `next` when `live` already has, from someone else, one of the ids that are new
 * to them: theirs takes another one, and what they wrote about it follows it. Both stay.
 */
export function newIdsApart(base: JsonObject, next: JsonObject, live: JsonObject): JsonObject {
  const main = diagramApart(base, next, live);
  if (!Array.isArray(main.pages)) return main;
  const before = byId(base.pages);
  const now = byId(live.pages);
  const taken = new Set([...before.keys(), ...now.keys(), ...byId(main.pages).keys()]);
  const pages = main.pages.map((page): Json => {
    if (!isObject(page) || typeof page.id !== 'string') return page;
    const old = before.get(page.id);
    const other = now.get(page.id);
    if (!old) return !other || sameJson(other, page) ? page : { ...page, id: freshId(page.id, taken) };
    if (!isObject(page.diagram) || !other || !isObject(other.diagram)) return page;
    const diagram = diagramApart(isObject(old.diagram) ? old.diagram : {}, page.diagram, other.diagram);
    return diagram === page.diagram ? page : { ...page, diagram };
  });
  return { ...main, pages };
}
