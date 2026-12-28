import { isObject } from 'oak-format/engine/model/model.js';
import type { Json, JsonObject } from './json-yjs.js';

/* What each object of a document is, and which of its lists and objects count as not being there when they are empty. */

/**
 * Lists and objects every diagram keeps even when empty, so concurrent first items share one container. Empty ones are
 * left out of the JSON people see, and a JSON without them empties them instead of deleting them.
 */
export const SHARED_CONTAINERS: Readonly<Record<string, 'list' | 'object'>> = { comments: 'list', positions: 'object' };

/** The field of a document: a piece or a style may be named as something that every object has (`constructor`). */
export const own = <T>(json: Readonly<Record<string, T>>, key: string): T | undefined => (Object.hasOwn(json, key) ? json[key] : undefined);

/** What an object is: a diagram (the document root, or a page's), the definitions of format 4 of one kind, the effects, the packages, a page, its animation, another way it plays, a step, what a touch does, an action, a row of a table, an endpoint, something small in a list that is drawn in its order (a participant, a task, a group), or anything else. */
export type Place = 'diagram' | 'definitions' | 'effects' | 'packages' | 'page' | 'animation' | 'scenario' | 'step' | 'tap' | 'action' | 'row' | 'endpoint' | 'entry' | 'other';

/** What the objects that a key holds are, itself or in its list, when the key says it. */
const PLACES: Readonly<Record<Place, Readonly<Record<string, Place>>>> = {
  // A box that says its type looks like a diagram.
  diagram: { values: 'definitions', templates: 'definitions', transitions: 'definitions', effects: 'effects', packages: 'packages', pages: 'page', animate: 'animation', scenarios: 'scenario', taps: 'tap', endpoints: 'endpoint', participants: 'entry', groups: 'entry' },
  // A definition may have any name, also `type`.
  definitions: {},
  effects: {},
  packages: {},
  page: {},
  animation: { steps: 'step' },
  // A datum may have any name, also `type`.
  scenario: { steps: 'step', data: 'other', seen: 'other' },
  step: { actions: 'action' },
  tap: { actions: 'action' },
  action: { then: 'action' },
  row: {},
  endpoint: {},
  entry: {},
  other: { rows: 'row', endpoints: 'endpoint', tasks: 'entry' },
};
/** An effect has the same as what a touch does: a list of actions. */
export const placeIn = (place: Place, key: string): Place | undefined => (place === 'effects' ? 'tap' : own(PLACES[place], key));

const isDiagramJson = (json: JsonObject): boolean => typeof json.type === 'string';
/** What `json` is; `known` is what the key that holds it says. */
export const placeOf = (json: JsonObject, known?: Place): Place => known ?? (isDiagramJson(json) ? 'diagram' : 'other');
export const placeAt = (place: Place, key: string, json: JsonObject): Place => placeOf(json, placeIn(place, key));

/**
 * Lists and objects that removing only empties, so what someone else adds to them at the same time stays. As the shared
 * ones, they are left out of the JSON while empty; unlike them, a document has them only once somebody writes them.
 */
const KEPT_CONTAINERS: Readonly<Record<Place, Readonly<Record<string, 'list' | 'object'>>>> = {
  diagram: { ...SHARED_CONTAINERS, colors: 'object', styles: 'object', motions: 'object', packets: 'object', icons: 'object', animate: 'object', datasets: 'object', bodies: 'object', values: 'object', templates: 'object', transitions: 'object', effects: 'object', packages: 'object', scenarios: 'list', taps: 'list', traces: 'list' },
  definitions: {},
  effects: {},
  packages: {},
  page: {},
  animation: { steps: 'list' },
  scenario: { data: 'object', seen: 'object' },
  step: { actions: 'list' },
  tap: {},
  action: { then: 'list' },
  row: {},
  endpoint: {},
  entry: {},
  other: {},
};
export const keptKind = (place: Place, key: string): 'list' | 'object' | undefined => own(KEPT_CONTAINERS[place], key);

/** Lists of things with a name of their own whose order a person chooses: a new order is a change too. */
export const isOrdered = (place: Place | undefined): boolean => place === 'page' || place === 'scenario' || place === 'row' || place === 'endpoint' || place === 'entry';

const WHOLE_LISTS: readonly string[] = ['dash', 'ease'];
/**
 * What says one thing with all that it has, such as a curve, the way of a packet, a new row, a question to a table or the two ends of a connection: as
 * with a plain value, of two people who change one at once, one of them stays, and what they wrote never mixes.
 */
export function isWhole(place: Place, key: string, value: Json | undefined): boolean {
  if (place === 'packages') return true;
  if (place === 'action' && (key === 'path' || key === 'row' || (key === 'on' && isObject(value)))) return true;
  if (key === 'data' && place !== 'scenario' && isObject(value) && typeof value.from === 'string') return true;
  return WHOLE_LISTS.includes(key) && Array.isArray(value) && value.every((item) => typeof item === 'number');
}

/** An animation whose steps were emptied and that says nothing else. One written as `{}` does say something: the automatic order. */
export const isEmptiedAnimation = (json: JsonObject): boolean => Array.isArray(json.steps) && json.steps.length === 0 && Object.keys(json).length === 1;

/** Whether `value`, at `key` of an object that is a `place`, is a container left empty, which counts as not being there. */
function isEmptyContainer(place: Place, key: string, value: Json | undefined): boolean {
  const kind = keptKind(place, key);
  if (kind === 'list') return Array.isArray(value) && value.length === 0;
  if (kind !== 'object' || !isObject(value)) return false;
  return key === 'animate' ? isEmptiedAnimation(value) : Object.keys(value).length === 0;
}

/** `json` without the containers left empty in it and in what it holds. A package stays as its author wrote it. */
export function withoutEmptyContainers(json: JsonObject, place: Place = 'diagram'): JsonObject {
  if (place === 'packages') return json;
  const entries: [string, Json][] = [];
  for (const [key, value] of Object.entries(json)) if (!isEmptyContainer(place, key, value)) entries.push([key, nested(value, placeIn(place, key))]);
  return Object.fromEntries(entries);
}

function nested(value: Json, known?: Place): Json {
  if (Array.isArray(value)) return value.map((item) => nested(item, known));
  return isObject(value) ? withoutEmptyContainers(value, placeOf(value, known)) : value;
}

/** Same diagram, a container left empty (comments, positions, styles…) counting as none. */
export function sameDoc(a: Json | undefined, b: Json | undefined): boolean {
  return a === b || (isObject(a) && isObject(b) ? sameObject(a, b, 'diagram') : sameValue(a, b));
}

function sameValue(a: Json | undefined, b: Json | undefined, known?: Place): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => sameValue(x, b[i], known));
  return isObject(a) && isObject(b) && sameObject(a, b, placeOf(a, known));
}

function sameObject(a: JsonObject, b: JsonObject, place: Place): boolean {
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = own(a, key);
    const y = own(b, key);
    if (x === undefined || y === undefined) {
      if (!isEmptyContainer(place, key, x ?? y)) return false;
    } else if (!sameValue(x, y, placeIn(place, key))) return false;
  }
  return true;
}
