import { isObject, type Json, type JsonObject } from 'oak-format/engine/model/model.js';
import { allowsSelfLoop } from './edit/edges.js';
import { boxOfRow } from 'oak-format/engine/model/data/endpoint-names.js';
import { attachedOwner, edgeObjects, graphKind } from 'oak-format/engine/model/ops.js';
import { followActions, followCalls, followEnds, followGroups, isEndpoint, mapActions, same, stepsOf, type Follow } from 'oak-format/engine/model/follow.js';
import { getAt, joinPath, parsePath } from 'oak-format/engine/model/path.js';
import { FORMAT_DATA } from 'oak-format/engine/model/look/rules.js';
import { objects, strings } from 'oak-format/engine/model/parts/common.js';
import type { ActionEdge } from 'oak-format/engine/model/scene/data.js';
import { holdsSomething, withActions } from 'oak-format/engine/model/scene/edit.js';
import { stepsWithActions } from 'oak-format/engine/model/scene/groups.js';
import { messagesIn } from 'oak-format/engine/model/scene/messages.js';
import { countActions } from 'oak-format/engine/model/scene/rules.js';
import { pieceIndex } from 'oak-format/engine/model/scene/targets.js';
import { allDocIds } from 'oak-format/engine/model/shapes.js';

/** What names a case, by its id, or a tap, by the piece it is on. */
export type CaseKey = 'id' | 'on';

/* The steps of the `animate` block name elements by id, by JSON path (parts without an id) and connections by their ends. Their actions name pieces by id and connections by their ends too, and so do the scenarios, the taps and the traces. */

export { renameHeat, renameInSteps, stepsOf, withSteps } from 'oak-format/engine/model/follow.js';

/** How many actions a diagram has at any depth: in its steps, its scenarios and its taps. */
export const actionCount = (doc: JsonObject): number => stepsWithActions(doc).reduce((sum, { step }) => sum + countActions(step.actions), 0);

/** The record with `from` under another name and in its place; without one, it goes away. */
const renamedKey = (record: JsonObject, from: string, to?: string): JsonObject =>
  Object.fromEntries(Object.entries(record).flatMap(([name, value]) => (name !== from ? [[name, value] as const] : to === undefined ? [] : [[to, value] as const])));

const withActionsChanged = (step: JsonObject, change: (action: JsonObject) => JsonObject | undefined): JsonObject =>
  step.actions === undefined ? step : { ...step, actions: mapActions(objects(step.actions), change) };

/** What a rename of a datum does to an action that changes it; without a new name, the action goes away. */
const datumFollower =
  (from: string, to?: string) =>
  (action: JsonObject): JsonObject | undefined =>
    action.do !== 'value' || action.data !== from ? action : to === undefined ? undefined : { ...action, data: to };

/** A scenario with one of its data under another name; without one, the datum goes away. Its place and its changes in the steps go with it. */
export function renameDatum(scenario: JsonObject, from: string, to?: string): JsonObject {
  const next = { ...scenario };
  for (const key of ['data', 'seen']) {
    const record = scenario[key];
    if (!isObject(record) || !Object.hasOwn(record, from)) continue;
    const left = renamedKey(record, from, to);
    if (Object.keys(left).length > 0) next[key] = left;
    else delete next[key];
  }
  if (!Array.isArray(scenario.steps)) return next;
  const steps = objects(scenario.steps);
  const change = datumFollower(from, to);
  return { ...next, steps: dropEmptied(steps, steps.map((step) => withActionsChanged(step, change))) };
}

/** The names of the data of a scenario. */
export const datumNames = (data: Json | undefined): string[] => (isObject(data) ? Object.keys(data) : []);

/** The taps after an edit of the scenarios: they change the data of whichever one was played, so a name that none of them has now goes from them too, or becomes `to`. */
export function settleTapData(before: JsonObject, after: JsonObject, to?: string): JsonObject {
  const namesIn = ({ scenarios }: JsonObject): string[] => objects(scenarios).flatMap(({ data }) => datumNames(data));
  const left = new Set(namesIn(after));
  const gone = new Set(namesIn(before).filter((name) => !left.has(name)));
  return [...gone].reduce((doc, name) => followGroups(doc, { steps: (steps) => steps, tap: tapChanger(datumFollower(name, to)), trace: (trace) => trace }), after);
}

/** What the scenes write in the meter of a box follows its new name; without one, they stop writing it. */
export function renameMetric(doc: JsonObject, box: string, from: string, to?: string): JsonObject {
  const change = (action: JsonObject): JsonObject | undefined => {
    const { metrics, ...rest } = action;
    if (action.do !== 'set' || action.on !== box || !isObject(metrics) || !Object.hasOwn(metrics, from)) return action;
    const left = renamedKey(metrics, from, to);
    if (Object.keys(left).length > 0) return { ...action, metrics: left };
    return isObject(rest.look) && Object.keys(rest.look).length > 0 ? rest : undefined;
  };
  const changed = (step: JsonObject): JsonObject => withActionsChanged(step, change);
  return followGroups(doc, {
    steps: (steps) => dropEmptied(steps, steps.map(changed)),
    tap: tapChanger(change),
    trace: (trace) => trace,
  });
}

/** The steps without those that lost all their actions and have nothing else. */
const dropEmptied = (old: readonly JsonObject[], now: readonly JsonObject[]): JsonObject[] =>
  now.flatMap((step, i) => {
    if (objects(step.actions).length > 0 || objects(old[i]?.actions).length === 0) return [step];
    const { actions: _actions, ...rest } = step;
    return holdsSomething(rest) ? [rest] : [];
  });

/** A tap with its actions changed; one that loses them all goes away. */
const tapChanger =
  (change: (action: JsonObject) => JsonObject | undefined) =>
  (tap: JsonObject): JsonObject | undefined =>
    dropEmptied([tap], [withActionsChanged(tap, change)])[0];

/** Index in `after` of the element at `index` of `before`: what the edit left alone at both ends keeps its place, the rest is looked up by content. */
function movedIndex(old: readonly string[], now: readonly string[], index: number): number | undefined {
  let head = 0;
  while (head < old.length && head < now.length && old[head] === now[head]) head++;
  if (index < head) return index;
  let tail = 0;
  while (tail < old.length - head && tail < now.length - head && old[old.length - 1 - tail] === now[now.length - 1 - tail]) tail++;
  if (index >= old.length - tail) return index + now.length - old.length;
  const found = now.indexOf(old[index] ?? '', head);
  if (found >= 0) return found;
  return now.length < old.length ? undefined : index;
}

/** The items of a list as text, written once per list: many steps ask for the same one. */
type TextsOf = (list: readonly Json[]) => readonly string[];

function textsOnce(): TextsOf {
  const done = new Map<readonly Json[], readonly string[]>();
  return (list) => {
    const texts = done.get(list) ?? list.map((v) => JSON.stringify(v));
    done.set(list, texts);
    return texts;
  };
}

function movedPath(before: JsonObject, after: JsonObject, path: string, textsOf: TextsOf): string | undefined {
  let old: Json | undefined = before;
  let now: Json | undefined = after;
  const out: (string | number)[] = [];
  for (const key of parsePath(path)) {
    let next: string | number = key;
    if (typeof key === 'number') {
      if (!Array.isArray(old) || !Array.isArray(now)) return undefined;
      const at = movedIndex(textsOf(old), textsOf(now), key);
      if (at === undefined) return undefined;
      next = at;
    }
    old = old === undefined ? undefined : getAt(old, String(key));
    now = now === undefined ? undefined : getAt(now, String(next));
    if (now === undefined) return undefined;
    out.push(next);
  }
  return joinPath(...out);
}

const joins = (line: JsonObject, { from, to }: ActionEdge): boolean => (line.from === from && line.to === to) || (line.from === to && line.to === from);

/** The connections of a diagram, or the messages of a sequence. */
const linesOf = (doc: JsonObject): JsonObject[] => (graphKind(doc) !== undefined ? edgeObjects(doc) : doc.type === 'sequence' ? messagesIn(doc).map(({ element }) => element) : []);

/** What an edit did to the connection between two elements: undefined when none is left between them. It keeps the direction in which it was named. */
function edgeFollower(before: JsonObject, after: JsonObject): Follow['edge'] {
  const [lines, linesNow] = [linesOf(before), linesOf(after)];
  return (ends) => {
    const at = lines.findIndex((line) => joins(line, ends));
    if (at < 0 || linesNow.some((line) => joins(line, ends))) return ends;
    const line = lines.length === linesNow.length ? linesNow[at] : undefined;
    if (typeof line?.from !== 'string' || typeof line.to !== 'string') return undefined;
    return lines[at]?.from === ends.from ? { from: line.from, to: line.to } : { from: line.to, to: line.from };
  };
}

/** A journey stays while its connections, wherever they go now, still follow one another. */
function pathFollower(edge: Follow['edge']): Follow['path'] {
  return (ids) => {
    const legs = ids.slice(1).map((to, i) => edge({ from: ids[i] ?? '', to }));
    const [first] = legs;
    const isWhole = legs.every((leg, i) => leg !== undefined && (i === 0 || legs[i - 1]?.to === leg.from));
    return first && isWhole ? [first.from, ...legs.flatMap((leg) => leg?.to ?? [])] : legs.length === 0 ? ids : undefined;
  };
}

/** What an edit that renamed nothing did to the pieces that actions name. A name that was wrong before stays. */
function pieceFollower(before: JsonObject, after: JsonObject): Follow['piece'] {
  const [old, now] = [pieceIndex(before, FORMAT_DATA), pieceIndex(after, FORMAT_DATA)];
  return (id) => (old.piece(id) && !now.piece(id) ? undefined : id);
}

/** A connection of an architecture to a row that went away goes to its box, and goes away with it. */
export function settleEnds(before: JsonObject, after: JsonObject): JsonObject {
  if (before.type !== 'architecture' || after.type !== 'architecture' || !Array.isArray(after.edges)) return after;
  const [old, now] = [pieceIndex(before, FORMAT_DATA), pieceIndex(after, FORMAT_DATA)];
  const end = (id: Json | undefined): Json | undefined => {
    if (typeof id !== 'string' || now.piece(id) || !isEndpoint(old.piece(id)?.path)) return id;
    const box = boxOfRow(id);
    return now.piece(box) ? box : undefined;
  };
  const edges = after.edges.flatMap((e): Json[] => {
    if (!isObject(e)) return [e];
    const [from, to] = [end(e.from), end(e.to)];
    if (from === e.from && to === e.to) return [e];
    return from === undefined || to === undefined || (from === to && !allowsSelfLoop(after)) ? [] : [{ ...e, from, to }];
  });
  return same(edges, after.edges) ? after : { ...after, edges };
}

/**
 * Keeps the steps, the scenarios, the taps and the traces true to an edit that did not write them: what left the document
 * leaves them and their actions, a connection that changed ends stays with its new ones, and parts named by path follow
 * their element. What was under an action or a call that goes takes its place. A step, a tap or a trace left with nothing
 * goes away; a scenario stays, with what it says.
 */
export function settleSteps(before: JsonObject, after: JsonObject): JsonObject {
  if (['animate', 'scenarios', 'taps', 'traces'].every((key) => after[key] === undefined)) return after;
  const known = allDocIds(before);
  const left = allDocIds(after);
  const textsOf = textsOnce();
  const edge = edgeFollower(before, after);
  const follow: Follow = { edge, path: pathFollower(edge), piece: pieceFollower(before, after) };
  const note = (doc: JsonObject, id: string): boolean => graphKind(doc) !== undefined && attachedOwner(doc, id) !== undefined;
  const followId = (id: string): string[] => {
    if (follow.piece(id) === undefined) return [];
    if (known.has(id) || note(before, id)) return left.has(id) || note(after, id) ? [id] : [];
    if (graphKind(after) !== undefined || !isObject(getAt(before, id))) return [id];
    const path = movedPath(before, after, id, textsOf);
    return path === undefined ? [] : [path];
  };

  const settled = (steps: readonly JsonObject[], old: readonly JsonObject[]): JsonObject[] =>
    steps.flatMap((step, i): JsonObject[] => {
      const s = step.actions !== undefined ? withActions(step, followActions(objects(step.actions), follow)) : step;
      const { ids: _ids, edges: _edges, ...rest } = s;
      if (s.ids === undefined) return s.actions !== undefined || Boolean(s.label) || step.actions === undefined ? [s] : [];
      const ids = strings(s.ids).flatMap(followId);
      if (ids.length === 0) return objects(s.actions).length > 0 ? [rest] : [];
      const edges = objects(s.edges).flatMap((e) => followEnds(e, edge) ?? []);
      const emptied = edges.length === 0 && objects(old[i]?.edges).length > 0;
      return [{ ids, ...(s.edges === undefined || emptied ? {} : { edges }), ...rest }];
    });
  const written = (list: readonly JsonObject[]): Json[] => list.map((s) => [s.ids ?? null, s.actions ?? null]);
  const held = (list: readonly JsonObject[]): Json[] => list.map((s) => [s.ids ?? null, s.edges ?? null, s.actions ?? null]);
  const oldItem = (key: 'scenarios' | 'taps', name: CaseKey, item: JsonObject): JsonObject | undefined => objects(before[key]).find((other) => other[name] === item[name]);
  const oldTraces = new Set(objects(before.traces).map((trace) => JSON.stringify(trace)));

  return followGroups(after, {
    piece: follow.piece,
    steps: (steps, owner, id) => {
      const old = owner === 'animate' ? stepsOf(before) : objects(oldItem('scenarios', 'id', { id })?.steps);
      if (steps.length === 0 || !same(written(old), written(steps))) return steps;
      const next = settled(steps, old);
      return same(held(next), held(steps)) ? steps : next;
    },
    tap: (tap) => {
      if (typeof tap.on === 'string' && follow.piece(tap.on) === undefined) return undefined;
      if (!same(oldItem('taps', 'on', tap)?.actions, tap.actions)) return tap;
      const actions = objects(tap.actions);
      const next = followActions(actions, follow);
      return next.length === 0 && actions.length > 0 ? undefined : same(next, actions) ? tap : { ...tap, actions: next };
    },
    trace: (trace) => {
      if (!oldTraces.has(JSON.stringify(trace))) return trace;
      const old = objects(trace.calls);
      const calls = followCalls(old, edge);
      return calls.length === 0 && old.length > 0 ? undefined : same(calls, old) ? trace : { ...trace, calls };
    },
  });
}
