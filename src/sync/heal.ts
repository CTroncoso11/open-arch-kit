import { cellFor, fitsColumn, isCell } from 'oak-format/engine/model/data/cells.js';
import { COLUMN_TYPES, type ColumnType } from 'oak-format/engine/model/data/types.js';
import { GRAPH_KEYS, isGraphKind } from 'oak-format/engine/model/graph-keys.js';
import { allDocIds, NOT_PIECES } from 'oak-format/engine/model/doc-ids.js';
import { ACTION_KINDS } from 'oak-format/engine/model/kinds.js';
import { ACTION_LEVELS_MAX } from 'oak-format/engine/model/limits.js';
import { firstUse, withFormat } from 'oak-format/engine/model/look/format.js';
import { FORMAT_DATA, FORMAT_STYLES } from 'oak-format/engine/model/look/rules.js';
import { isObject, type Json, type JsonObject } from 'oak-format/engine/model/model.js';
import { addPage, isPagesDoc } from 'oak-format/engine/model/pages.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import { parsePath } from 'oak-format/engine/model/path.js';
import { holdsSomething, withNext } from 'oak-format/engine/model/scene/edit.js';
import { actionProblems } from 'oak-format/engine/model/scene/rules.js';
import { pieceIndex, type PieceIndex } from 'oak-format/engine/model/scene/targets.js';
import { fromTable, healSankey, healTopic } from './heal-flows.js';
import { healInserts, oncePerRow } from './heal-rows.js';
import { withIdsApart, withShapesApart } from './ids-apart.js';
import { textOfKey } from './rows.js';

/*
 * Several people can each leave a file right and, together, one that does not read: the points of an animation out of
 * order, an action with the kind that one person chose and an option that another one gave to the old kind. This puts
 * right what a merge can do, and nothing else: any other mistake, and going over a limit, stays for people to see.
 * What is right comes back as the same object.
 */

const withKey = (owner: JsonObject, key: string, value: Json): JsonObject => (owner[key] === value ? owner : { ...owner, [key]: value });

function healList(list: Json[], heal: (item: JsonObject) => readonly JsonObject[]): Json[] {
  const healed = list.map((item) => (isObject(item) ? heal(item) : [item]));
  return healed.every((items, i) => items.length === 1 && items[0] === list[i]) ? list : healed.flat();
}

const inList = (owner: JsonObject, key: string, heal: (item: JsonObject) => readonly JsonObject[]): JsonObject => {
  const list = owner[key];
  return Array.isArray(list) ? withKey(owner, key, healList(list, heal)) : owner;
};

/** The points in order, and those that two people put in the same place in one. */
function healFrames(motion: JsonObject): JsonObject {
  const { frames } = motion;
  if (!Array.isArray(frames)) return motion;
  const points = objects(frames);
  const places = points.map(({ at }) => at);
  const isOrdered = places.every((at, i) => i === 0 || Number(at) > Number(places[i - 1]));
  if (isOrdered || points.length < frames.length || !places.every((at) => typeof at === 'number')) return motion;
  const byPlace = new Map<Json | undefined, JsonObject>();
  for (const point of points) byPlace.set(point.at, { ...byPlace.get(point.at), ...point });
  return { ...motion, frames: [...byPlace.values()].sort((a, b) => Number(a.at) - Number(b.at)) };
}

const NAMES_MANY: readonly Json[] = ['show', 'hide'];

/** Whether a kind of action has this option and takes this value in it. */
const takes = (kind: Json, key: string, value: Json): boolean => !actionProblems({ do: kind, [key]: value }).some(({ path }) => path[0] === key);

/** An action whose kind one person changed while another one changed its options: what its kind does not have goes. */
function healAction(action: JsonObject): JsonObject {
  if (actionProblems(action).length === 0) return action;
  // Two people gave it another kind: of the one that lost, `send` is the only one that leaves the other without its piece.
  const kind = action.on === undefined && action.path !== undefined && action.packet !== undefined ? 'send' : (action.do ?? '');
  const isMany = NAMES_MANY.includes(kind);
  const entries = Object.entries({ ...action, do: kind }).flatMap(([key, value]): [string, Json][] => {
    const right = key !== 'on' ? value : isMany && !Array.isArray(value) ? [value] : !isMany && Array.isArray(value) ? (value[0] ?? '') : value;
    const isForeign = key !== 'do' && !takes(kind, key, right) && ACTION_KINDS.some((other) => takes(other, key, value));
    return isForeign ? [] : [[key, right]];
  });
  const { follow, ...rest } = Object.fromEntries(entries);
  // One person sent the camera to a piece and another one after a packet.
  const healed = follow === undefined || (kind === 'camera' && rest.to !== undefined) ? rest : { ...rest, follow };
  return actionProblems(healed).length === 0 ? healed : action;
}

/** Deeper than the last level, the actions of one that another person put further in go beside the one that has them. */
function healActions(level: number): (action: JsonObject) => JsonObject[] {
  return (action) => {
    const healed = healAction(action);
    if (level < ACTION_LEVELS_MAX) return [withActions(healed, 'then', level + 1)];
    const under = objects(healed.then);
    return under.length === 0 ? [healed] : [withNext(healed, []), ...under.flatMap(healActions(level))];
  };
}

function withActions(owner: JsonObject, key: string, level: number): JsonObject {
  const healed = inList(owner, key, healActions(level));
  return Array.isArray(healed[key]) ? withKey(healed, key, oncePerRow(healed[key])) : healed;
}

/** The last thing with each key, in the place of the first one; what has no key stays. The same list when no key is repeated. */
function lastOfEach(list: Json[], keyOf: (item: Json) => string | undefined): Json[] {
  const byKey = new Map<string | number, Json>();
  for (const [i, item] of list.entries()) byKey.set(keyOf(item) ?? i, item);
  return byKey.size === list.length ? list : [...byKey.values()];
}
const nameOf = (item: Json): string | undefined => (isObject(item) && typeof item.name === 'string' ? item.name : undefined);

const typeOf = (column: Json | undefined): ColumnType | undefined => (isObject(column) ? COLUMN_TYPES.find((type) => type === column.type) : undefined);

/** One person gave a column another type while another one wrote a cell that does not fit in it: the column is text again, which loses nothing. */
function withCellsThatFit(set: JsonObject): JsonObject {
  const { columns, rows } = set;
  if (!Array.isArray(columns) || !Array.isArray(rows)) return set;
  const isLoose = columns.map((column, i) => {
    const type = typeOf(column);
    return type !== undefined && rows.some((row) => Array.isArray(row) && isCell(row[i]) && !fitsColumn(row[i], type));
  });
  if (!isLoose.includes(true)) return set;
  return {
    ...set,
    columns: columns.map((column, i) => (isLoose[i] && isObject(column) ? { ...column, type: 'text' } : column)),
    rows: rows.map((row) => (Array.isArray(row) ? row.map((cell, i) => (isLoose[i] && isCell(cell) ? cellFor(cell, 'text') : cell)) : row)),
  };
}

/** Two people added a column with the same name, or a row with the same key: one of each. */
function healDataset(set: JsonObject): JsonObject {
  const { columns, rows } = withCellsThatFit(set);
  if (!Array.isArray(columns) || columns.length === 0 || !Array.isArray(rows) || !rows.every((row) => Array.isArray(row))) return set;
  const own = lastOfEach(columns, nameOf);
  const places = own.map((column) => columns.indexOf(column));
  const even = rows.map((row) => (own === columns && row.length === columns.length ? row : places.map((i) => row[i] ?? null)));
  const kept = lastOfEach(even, (row) => (Array.isArray(row) ? textOfKey(row[0]) : undefined));
  if (own === set.columns && kept.length === rows.length && kept.every((row, i) => row === rows[i])) return rows === set.rows ? set : { ...set, rows };
  return { ...set, columns: own, rows: kept };
}

/** One field for each name, with the value of the last one. */
const healPacket = (packet: JsonObject): JsonObject => (Array.isArray(packet.fields) ? withKey(packet, 'fields', lastOfEach(packet.fields, nameOf)) : packet);

/** Two people gave an action to the same piece: both play when it is touched. */
function healTaps(taps: Json[]): Json[] {
  const byPiece = new Map<Json | undefined, Json>();
  for (const [i, tap] of taps.entries()) {
    const key = isObject(tap) && typeof tap.on === 'string' ? tap.on : i;
    const first = byPiece.get(key);
    byPiece.set(key, isObject(first) && isObject(tap) ? { ...first, actions: [...objects(first.actions), ...objects(tap.actions)] } : tap);
  }
  return byPiece.size === taps.length ? taps : [...byPiece.values()];
}

const isEmpty = (list: Json | undefined): boolean => list === undefined || (Array.isArray(list) && list.length === 0);

/** A step that lost its last element stays while it does or says something. */
function healStep(step: JsonObject): JsonObject[] {
  const healed = withActions(step, 'actions', 1);
  if (!healed.label && ['ids', 'edges', 'actions'].every((key) => isEmpty(healed[key]))) return [];
  if (healed.ids === undefined || !isEmpty(healed.ids) || !holdsSomething(healed)) return [healed];
  const { ids: _ids, ...rest } = healed;
  return [rest];
}

function inRecord(owner: JsonObject, key: string, heal: (value: JsonObject) => JsonObject): JsonObject {
  const found = owner[key];
  if (!isObject(found)) return owner;
  const entries = Object.entries(found).map(([name, value]): [string, Json] => [name, isObject(value) ? heal(value) : value]);
  return entries.every(([name, value]) => value === found[name]) ? owner : { ...owner, [key]: Object.fromEntries(entries) };
}

const healSteps = (owner: JsonObject): JsonObject => inList(owner, 'steps', healStep);
/** A tap without actions does nothing. */
const healTap = (tap: JsonObject): JsonObject[] => {
  const healed = withActions(tap, 'actions', 1);
  return isEmpty(healed.actions) ? [] : [healed];
};

/** The rows of the boxes, also inside the zones: two people gave the same id to a new one. */
const inZones = (owner: JsonObject): JsonObject => inList(inList(owner, 'nodes', (box) => [withIdsApart(box, 'endpoints')]), 'zones', (zone) => [inZones(zone)]);

const withoutKey = (owner: JsonObject, key: string): JsonObject => {
  const { [key]: _gone, ...rest } = owner;
  return rest;
};

const isEdgeTarget = (value: Json): value is JsonObject & { from: string; to: string } =>
  isObject(value) && typeof value.from === 'string' && typeof value.to === 'string' && Object.keys(value).length === 2;

const targetExists = (target: Json, pieces: PieceIndex): boolean => {
  if (typeof target === 'string') return pieces.piece(target) !== undefined;
  if (isEdgeTarget(target)) return pieces.of({ from: target.from, to: target.to }) !== undefined;
  return true;
};

const wayExists = (path: string[], pieces: PieceIndex): boolean =>
  path.every((id) => pieces.piece(id) !== undefined) && path.slice(1).every((to, i) => pieces.of({ from: path[i] ?? '', to }) !== undefined);

/** Whether a name is one of the data that the steps can change. */
type IsDatum = (name: string) => boolean;
const anyDatum: IsDatum = () => true;

function cleanAction(action: JsonObject, pieces: PieceIndex, isDatum: IsDatum): JsonObject | undefined {
  switch (action.do) {
    case 'send': {
      const { path } = action;
      return Array.isArray(path) && path.every((id): id is string => typeof id === 'string') && !wayExists(path, pieces) ? undefined : action;
    }
    case 'play':
    case 'run':
    case 'set': {
      const { on } = action;
      return on !== undefined && (typeof on === 'string' || isEdgeTarget(on)) && !targetExists(on, pieces) ? undefined : action;
    }
    case 'show':
    case 'hide': {
      const { on } = action;
      if (!Array.isArray(on)) return action;
      const kept = on.filter((target) => (typeof target !== 'string' && !isEdgeTarget(target)) || targetExists(target, pieces));
      return kept.length === on.length ? action : kept.length === 0 ? undefined : { ...action, on: kept };
    }
    case 'count':
    case 'write': {
      const { on } = action;
      return typeof on === 'string' && pieces.piece(on) === undefined ? undefined : action;
    }
    case 'camera': {
      const { to } = action;
      return typeof to === 'string' && pieces.piece(to) === undefined ? undefined : action;
    }
    case 'value': {
      const { data } = action;
      return typeof data === 'string' && !isDatum(data) ? undefined : action;
    }
    default:
      return action;
  }
}

function cleanActions(actions: Json[], pieces: PieceIndex, isDatum: IsDatum = anyDatum): Json[] {
  let changed = false;
  const out = actions.flatMap((item): Json[] => {
    if (!isObject(item)) return [item];
    const under = item.then;
    const then = Array.isArray(under) ? cleanActions(under, pieces, isDatum) : under;
    const now = cleanAction(item, pieces, isDatum);
    if (now === undefined) {
      changed = true;
      return objects(then);
    }
    if (then !== under) {
      changed = true;
      return [withNext(now, objects(then))];
    }
    if (now !== item) changed = true;
    return [now];
  });
  return changed ? out : actions;
}

/** As `events.3`. */
const FILE_PATH = /^[a-z]+(\.\w+)+$/i;

/**
 * Whether a step still draws something with this name: a piece, a part of one (`3__note`), a part with an id of its own (a
 * task) or a path of the file. Of the other names only the drawing knows, as those of the links of a Sankey.
 */
function isDrawn(id: string, pieces: PieceIndex, diagram: JsonObject, ids: () => ReadonlySet<string>): boolean {
  if (pieces.piece(id) !== undefined || pieces.piece(id.split('__')[0] ?? id) !== undefined || ids().has(id)) return true;
  if (!FILE_PATH.test(id)) return !isGraphKind(String(diagram.type));
  let value: Json | undefined = diagram;
  for (const part of parsePath(id)) {
    if (Array.isArray(value) && typeof part === 'number') value = value[part];
    else if (isObject(value) && typeof part === 'string' && Object.hasOwn(value, part)) value = value[part];
    else return false;
  }
  return true;
}

/** Only an action that names what is gone stops a file of `format 2`; with `format 3` what a step highlights goes too. */
function cleanStep(step: JsonObject, pieces: PieceIndex, diagram: JsonObject, hasData: boolean, known: () => ReadonlySet<string>, isDatum: IsDatum): JsonObject {
  let next = step;
  if (Array.isArray(step.actions)) {
    const actions = cleanActions(step.actions, pieces, isDatum);
    if (actions !== step.actions) next = actions.length === 0 ? withoutKey(next, 'actions') : withKey(next, 'actions', actions);
  }
  if (hasData && Array.isArray(step.ids)) {
    const ids = step.ids.filter((id) => typeof id !== 'string' || isDrawn(id, pieces, diagram, known));
    if (ids.length !== step.ids.length) next = withKey(next, 'ids', ids);
  }
  if (hasData && Array.isArray(step.edges)) {
    const edges = step.edges.filter((edge) => !isEdgeTarget(edge) || pieces.of({ from: edge.from, to: edge.to }) !== undefined);
    if (edges.length !== step.edges.length) next = edges.length === 0 ? withoutKey(next, 'edges') : withKey(next, 'edges', edges);
  }
  return next;
}

/** The places of the data of a scenario: one is in one box or in the packet, and goes away with its datum and with its box. */
function cleanSeen(scenario: JsonObject, pieces: PieceIndex, isDatum: IsDatum): JsonObject {
  const { seen } = scenario;
  if (!isObject(seen)) return scenario;
  const names = Object.keys(seen);
  const kept = Object.entries(seen).flatMap(([name, place]): [string, Json][] => {
    if (!isDatum(name)) return [];
    if (!isObject(place) || typeof place.on !== 'string') return [[name, place]];
    if (pieces.piece(place.on) === undefined) return [];
    return [[name, place.travels === undefined ? place : withoutKey(place, 'travels')]];
  });
  if (kept.length === names.length && kept.every(([name, place]) => place === seen[name])) return scenario;
  return kept.length === 0 ? withoutKey(scenario, 'seen') : withKey(scenario, 'seen', Object.fromEntries(kept));
}

function cleanCalls(calls: Json[], pieces: PieceIndex): Json[] {
  let changed = false;
  const out = calls.flatMap((call): Json[] => {
    if (!isObject(call)) return [call];
    const under = call.calls;
    const kids = Array.isArray(under) ? cleanCalls(under, pieces) : under;
    const gone = typeof call.from === 'string' && typeof call.to === 'string' && pieces.of({ from: call.from, to: call.to }) === undefined;
    if (gone) {
      changed = true;
      return objects(kids);
    }
    if (!Array.isArray(kids) || (kids === under && kids.length > 0)) return [call];
    changed = true;
    return kids.length === 0 ? [withoutKey(call, 'calls')] : [withKey(call, 'calls', kids)];
  });
  return changed ? out : calls;
}

const isWholeDiagram = (diagram: JsonObject): boolean => {
  const { type } = diagram;
  if (typeof type !== 'string' || type === 'pages') return false;
  if (isGraphKind(type)) {
    const { nodes, edges, zones } = GRAPH_KEYS[type];
    // An architecture may have all its boxes in its zones.
    return (Array.isArray(diagram[nodes]) || (zones !== undefined && Array.isArray(diagram[zones]))) && (type === 'flow' || Array.isArray(diagram[edges]));
  }
  if (type === 'sequence') return Array.isArray(diagram.participants) && Array.isArray(diagram.steps);
  return true;
};

/** What names a piece that is gone goes with it: its actions, its steps, its tap and its calls. */
function withPieces(diagram: JsonObject, format: number | undefined): JsonObject {
  if (!isWholeDiagram(diagram) || (format ?? 1) < FORMAT_STYLES) return diagram;
  const pieces = pieceIndex(diagram, format);
  let ids: ReadonlySet<string> | undefined;
  const known = (): ReadonlySet<string> => (ids ??= allDocIds(diagram, NOT_PIECES));
  const stepWith =
    (isDatum: IsDatum) =>
    (item: JsonObject): readonly JsonObject[] =>
      healStep(cleanStep(item, pieces, diagram, (format ?? 1) >= FORMAT_DATA, known, isDatum));
  const step = stepWith(anyDatum);
  let next = inList(diagram, 'scenarios', (scenario) => {
    const { data } = scenario;
    const isDatum: IsDatum = (name) => isObject(data) && Object.hasOwn(data, name);
    const placed = cleanSeen(scenario, pieces, isDatum);
    return [Array.isArray(placed.steps) ? inList(placed, 'steps', stepWith(isDatum)) : placed];
  });
  if (isObject(next.animate)) {
    const animate = next.animate;
    const stepped = inList(animate, 'steps', step);
    if (stepped !== animate) {
      if (Array.isArray(stepped.steps) && stepped.steps.length === 0) {
        const rest = withoutKey(stepped, 'steps');
        next = Object.keys(rest).length === 0 ? withoutKey(next, 'animate') : withKey(next, 'animate', rest);
      } else next = withKey(next, 'animate', stepped);
    }
  }
  const tapped = inList(next, 'taps', (tap) => {
    if (typeof tap.on === 'string' && pieces.piece(tap.on) === undefined) return [];
    let healed = tap;
    if (Array.isArray(tap.actions)) {
      const actions = cleanActions(tap.actions, pieces);
      if (actions !== tap.actions) {
        if (actions.length === 0) return [];
        healed = withKey(healed, 'actions', actions);
      }
    }
    return isEmpty(healed.actions) ? [] : [healed];
  });
  next = Array.isArray(diagram.taps) && diagram.taps.length > 0 && Array.isArray(tapped.taps) && tapped.taps.length === 0 ? withoutKey(tapped, 'taps') : tapped;
  const traced = inList(next, 'traces', (trace) => {
    if (!Array.isArray(trace.calls)) return [trace];
    const calls = cleanCalls(trace.calls, pieces);
    return calls.length === 0 ? [] : [withKey(trace, 'calls', calls)];
  });
  return Array.isArray(next.traces) && next.traces.length > 0 && Array.isArray(traced.traces) && traced.traces.length === 0 ? withoutKey(traced, 'traces') : traced;
}

/** Two people took out the last tasks of a section, which goes with them, or moved the same task. */
const healSections = (gantt: JsonObject): JsonObject => inList(gantt, 'sections', (section) => (Array.isArray(section.tasks) && section.tasks.length === 0 ? [] : [withIdsApart(section, 'tasks')]));

/** Two people moved the same page, or deleted the last two: a file always has one. */
const healPages = (doc: JsonObject): JsonObject => (isPagesDoc(doc) && Array.isArray(doc.pages) && doc.pages.length === 0 ? addPage(doc, '', { type: 'flow', nodes: [], edges: [] }).doc : withIdsApart(doc, 'pages'));

function healType(diagram: JsonObject): JsonObject {
  switch (diagram.type) {
    case 'sankey':
      return healSankey(diagram);
    case 'topic':
      return healTopic(diagram);
    case 'chart':
      return fromTable(diagram, ['categories', 'series', 'points', 'matrix']);
    case 'sequence':
      return withIdsApart(diagram, 'participants');
    case 'gantt':
      return healSections(diagram);
    default:
      return healPages(diagram);
  }
}

export function healDiagram(diagram: JsonObject, inherited?: number): JsonObject {
  const format = typeof diagram.format === 'number' ? diagram.format : inherited;
  const moved = inRecord(inRecord(diagram, 'motions', healFrames), 'transitions', healFrames);
  const acted = inRecord(moved, 'effects', (effect) => withActions(effect, 'actions', 1));
  const defined = inRecord(inRecord(acted, 'packets', healPacket), 'datasets', healDataset);
  const played = inList(inList(defined, 'scenarios', (scenario) => [healSteps(scenario)]), 'taps', healTap);
  const placed = diagram.type === 'architecture' ? inZones(played) : played;
  const own = healType(placed);
  const named = withShapesApart(withIdsApart(withIdsApart(withIdsApart(own, 'scenarios'), 'shapes'), 'comments'));
  const healed = Array.isArray(named.taps) ? withKey(named, 'taps', healTaps(named.taps)) : named;
  const stepped = isObject(healed.animate) ? withKey(healed, 'animate', healSteps(healed.animate)) : healed;
  return withPieces(stepped, format);
}

/** The same for a file: its definitions and those of its pages, and the steps of each diagram. */
export const healDoc = (doc: JsonObject): JsonObject => {
  const format = typeof doc.format === 'number' ? doc.format : undefined;
  const healed = inList(healDiagram(doc, format), 'pages', (page) => [isObject(page.diagram) ? withKey(page, 'diagram', healDiagram(page.diagram, format)) : page]);
  return format === undefined ? healed : withFormatOfAll(healInserts(healed), format);
};

/** One person brought something of a newer format while another one wrote an older number. What an action says is left for people to see: it can be a mistake. */
function withFormatOfAll(doc: JsonObject, format: number): JsonObject {
  const use = firstUse(doc, format);
  return use && !use.path.includes('animate') ? withFormat(doc, use.format) : doc;
}
