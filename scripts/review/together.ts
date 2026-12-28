import { isDeepStrictEqual } from 'node:util';
import * as Y from 'yjs';
import { z } from 'zod';
import { COMMANDS, runCommand } from '../../src/commands/index.js';
import { parseOak, toOak } from 'oak-format/engine/dsl/index.js';
import type { Json, JsonObject } from 'oak-format/engine/model/model.js';
import { isObject } from 'oak-format/engine/model/model.js';
import { canRead, checkDiagram, wrongIn } from 'oak-format/engine/read-diagram.js';
import { healDoc } from '../../src/sync/heal.js';
import { DOC_ROOT, jsonSync } from '../../src/sync/json-yjs.js';
import { documentOf, isRightDocument, casesFrom, randomOf, savedCases, type CaseGroup, type DocumentType, type Mismatch, type Random, type ReviewCheck } from './lib.js';

/* Two or three people change a copy of the same file through the real sync, and the copies are joined. */

/**
 * What the product says it does not keep, so it is not a fault here. The first two are written in
 * src/sync/scene-merge.test.ts, the third in `applyChanges` of json-yjs.ts, the fourth in places.ts, the last two in heal*.ts.
 */
const KNOWN_LIMITS = [
  'two people who move the same action at the same time leave it twice',
  'an action that one moves and changes at once can go with the one that another deletes',
  'a new order is carried over only for pages, scenarios, rows, endpoints, participants, tasks and groups',
  'of two people who write one whole value (a question to a table, a path, a new row, the ends of a line) one stays',
  'what two right changes leave wrong together is repaired: a link that closes a loop goes',
  'a limit that two people pass together stays for people to see',
] as const;

/** The words with which the product says that a limit is passed. */
const OVER_LIMIT = /admite hasta|como máximo/;

/* ---------- the inputs ---------- */

type Call = { name: string; args: Json; page: string };
/** Each person has their calls, or the file that they end with. `order` says in which order the updates arrive. */
type Input = { base: JsonObject; people: Call[][]; order: number; late: boolean };
type Saved = { about: string; base: JsonObject; versions: JsonObject[]; want?: JsonObject; size?: JsonObject };

const CTX = { boxes: {}, now: '2026-12-26T10:00:00.000Z', author: { name: 'A', agent: true }, refusal: wrongIn };
const COMMANDS_HERE = COMMANDS.filter(({ name, replaces }) => !replaces && !name.startsWith('raw'));
const FOCUS = /^(dataset_edit|body_edit|sankey_edit|topic_edit|endpoint_edit|chart_edit|chart_shape|scenario_edit|tap_edit|trace_edit|heat_set|animation_edit|add_node)$/;
const FOCUS_TYPES: readonly DocumentType[] = ['architecture', 'flow', 'sankey', 'topic', 'chart', 'sequence', 'pages'];
const NAMES = ['x1', 'nuevo', 'constructor', '__proto__', 'a.b', 'n', 'data', 'all', 'color', 'red', '1', '', 'Hola "x"'] as const;

interface Schema {
  $ref?: string;
  $defs?: Record<string, Schema>;
  const?: Json;
  enum?: Json[];
  anyOf?: Schema[];
  oneOf?: Schema[];
  allOf?: Schema[];
  type?: string | string[];
  minimum?: number;
  maximum?: number;
  minItems?: number;
  prefixItems?: Schema[];
  items?: Schema;
  properties?: Record<string, Schema>;
  required?: string[];
  additionalProperties?: boolean | Schema;
}

const SCHEMAS = new Map<string, Schema>(COMMANDS_HERE.map(({ name, args }) => [name, z.toJSONSchema(args, { io: 'input', unrepresentable: 'any' }) as Schema]));

interface Words {
  ids: string[];
  texts: string[];
  lists: Map<string, Json[]>;
}

function wordsOf(value: Json, words: Words, key = ''): Words {
  if (typeof value === 'string' && value.length < 40) (key === 'id' ? words.ids : words.texts).push(value);
  if (Array.isArray(value)) {
    if (value.length > 0) words.lists.set(key, value);
    for (const item of value) wordsOf(item, words, key);
  } else if (isObject(value)) {
    if (typeof value.from === 'string' && typeof value.to === 'string') words.ids.push(`${value.from}->${value.to}`);
    for (const [name, item] of Object.entries(value)) {
      if (!['title', 'type', 'label', 'name', 'id', 'on', 'from', 'to', 'format', 'kind'].includes(name)) words.texts.push(name);
      wordsOf(item, words, name);
    }
  }
  return words;
}

/** Arguments that the schema takes, with names that the file has. */
function argsOf(random: Random, schema: Schema, root: Schema, words: Words, key = '', depth = 0): Json {
  const next = (of: Schema, name = key): Json => argsOf(random, of, root, words, name, depth + 1);
  if (depth > 6) return 'x';
  if (schema.$ref) return next(schema.$ref.startsWith('#/$defs/') ? (root.$defs?.[schema.$ref.slice(8)] ?? {}) : root);
  if (schema.const !== undefined) return schema.const;
  if (schema.enum) return random.pick(schema.enum);
  const union = schema.anyOf ?? schema.oneOf;
  if (union) return next(random.pick(union));
  if (schema.allOf?.[0]) return next(schema.allOf[0]);
  const type = Array.isArray(schema.type) ? random.pick(schema.type) : schema.type;
  if (type === 'string') {
    const isName = key === '' || /^(id|ids|from|to|box|on|ref|refs|page|parent|name|item|column)$/i.test(key);
    return random.pick(random.chance(isName ? 0.7 : 0.3) ? words.ids : random.chance(0.6) ? words.texts : NAMES);
  }
  if (type === 'integer' || type === 'number') {
    const low = Math.max(schema.minimum ?? 0, 0);
    return random.between(low, Math.max(low, Math.min(schema.maximum ?? 9, random.pick([3, 5, 300]))));
  }
  if (type === 'boolean') return random.chance(0.5);
  if (type === 'null') return null;
  if (type === 'array') {
    if (schema.prefixItems) return schema.prefixItems.map((item) => next(item));
    const known = words.lists.get(key);
    if (known && random.chance(0.6)) return structuredClone(known);
    const count = Math.max(schema.minItems ?? 0, random.between(0, 3));
    return Array.from({ length: count }, () => next(schema.items ?? {}));
  }
  if (type === 'object' || schema.properties) {
    const required = new Set(schema.required ?? []);
    const entries = Object.entries(schema.properties ?? {}).filter(([name]) => required.has(name) || random.chance(0.35));
    const own: [string, Json][] = entries.map(([name, of]) => [name, next(of, name)]);
    const more = schema.additionalProperties;
    if (typeof more === 'object') for (let i = random.between(0, 2); i > 0; i--) own.push([random.pick(words.texts), next(more, '')]);
    return Object.fromEntries(own);
  }
  return random.pick([random.pick(words.texts), random.between(0, 99), true]);
}

const pagesIn = (doc: JsonObject): JsonObject[] => (Array.isArray(doc.pages) ? doc.pages.filter(isObject) : []);

const applied = (doc: JsonObject, { name, args, page }: Call): JsonObject => runCommand(doc, { name, args, ...(page ? { page } : {}) }, CTX).doc ?? doc;

/** A call that changes `doc` and leaves a right file, when some try finds one. */
function callOn(random: Random, doc: JsonObject, focus: boolean): { call: Call; doc: JsonObject } | undefined {
  for (let attempt = 0; attempt < 40; attempt++) {
    const pages = pagesIn(doc);
    const page = pages.length > 0 ? random.pick(pages) : undefined;
    const view = page && isObject(page.diagram) ? page.diagram : doc;
    const fitting = COMMANDS_HERE.filter(({ types }) => !types || types.some((type) => type === view.type));
    const focused = fitting.filter(({ name }) => FOCUS.test(name));
    const { name } = random.pick(focus && focused.length > 0 && random.chance(0.85) ? focused : fitting);
    const schema = SCHEMAS.get(name) ?? {};
    const words = wordsOf(doc, { ids: ['x'], texts: ['x'], lists: new Map() });
    const call: Call = { name, args: argsOf(random, schema, schema, words), page: typeof page?.id === 'string' ? page.id : '' };
    try {
      const next = applied(doc, call);
      if (next !== doc && isRightDocument(next)) return { call, doc: next };
    } catch {
      /* A command that throws is for another check. */
    }
  }
  return undefined;
}

function inputOf(random: Random, focus: boolean): Input {
  const type = focus ? random.pick(FOCUS_TYPES) : undefined;
  const base = documentOf(random, { ...(type ? { type } : {}), ...(focus ? { format: 3 } : {}), size: 3 });
  const people = Array.from({ length: random.chance(0.35) ? 3 : 2 }, () => {
    const calls: Call[] = [];
    let doc = base;
    for (let i = random.between(1, 3); i > 0; i--) {
      const made = callOn(random, doc, focus);
      if (!made) break;
      calls.push(made.call);
      doc = made.doc;
    }
    return calls;
  });
  return { base, people, order: random.below(1_000_000), late: random.chance(0.3) };
}

/* ---------- the copies ---------- */

const sync = jsonSync(Y);

function copiesOf(start: JsonObject, count: number): Y.Doc[] {
  const first = Y.encodeStateAsUpdate(sync.docFromJson(start));
  return Array.from({ length: count }, (_, i) => {
    const doc = new Y.Doc();
    doc.clientID = i + 1;
    Y.applyUpdate(doc, first);
    return doc;
  });
}

const write = (doc: Y.Doc, base: JsonObject, next: JsonObject): void => doc.transact(() => sync.applyChanges(doc.getMap(DOC_ROOT), base, next));

/** Everyone gets the updates of the others in an order of their own, and puts back what they lost, as the panel does. */
function join(docs: Y.Doc[], random: Random): boolean {
  for (let round = 0; round < 6; round++) {
    const updates = docs.map((doc) => Y.encodeStateAsUpdate(doc));
    for (const doc of docs) {
      const left = [...updates];
      while (left.length > 0) Y.applyUpdate(doc, left.splice(random.below(left.length), 1)[0] as Uint8Array);
    }
    if (!docs.map((doc) => sync.restoreLost(doc)).includes(true) && round > 0) return true;
  }
  return false;
}

/** As a file says it: an empty list or object is the same as none. */
function plain(value: Json): Json {
  if (Array.isArray(value)) return value.map(plain);
  if (!isObject(value)) return value;
  return Object.fromEntries(
    Object.entries(value)
      .map(([key, item]) => [key, plain(item)] as const)
      .filter(([, item]) => !(typeof item === 'object' && item !== null && Object.keys(item).length === 0)),
  );
}

const same = (a: Json, b: Json): boolean => isDeepStrictEqual(plain(a), plain(b));
const show = (value: Json | undefined): string => (value === undefined ? 'nothing' : JSON.stringify(value).slice(0, 300));
/** Without the names and numbers of the input, so the same fault has the same words. */
const kindOf = (text: string): string => text.replace(/"[^"]*"|«[^»]*»/g, '"…"').replace(/\d+/g, 'n').slice(0, 120);

/* ---------- what each person changed ---------- */

type Change = { path: string[]; kind: 'set' | 'remove' | 'add' | 'drop' | 'move' | 'place'; value?: Json };

/** Dictionaries and lists that the first one to write makes: two people who do it both keep what they put. */
const CONTAINERS = new Set(['datasets', 'bodies', 'positions', 'colors', 'styles', 'motions', 'packets', 'icons', 'scenarios', 'taps', 'traces', 'comments', 'shapes']);
/** What says how the rest of its object is read: who changes one touches all of it. */
const GOVERNORS = new Set(['columns', 'partitions', 'data', 'kind', 'categories', 'matrix', 'points', 'type', 'preset']);

/** Lists where a new order is also a change. */
const ORDERED = new Set(['pages', 'scenarios', 'endpoints', 'participants', 'tasks', 'groups']);

const nameIn = (item: Json): string | undefined => (isObject(item) ? [item.id, item.name].find((key): key is string => typeof key === 'string') : undefined);

function keyedOf(list: readonly Json[]): Map<string, Json> | undefined {
  const keyed = new Map(list.flatMap((item) => (nameIn(item) === undefined ? [] : [[`#${nameIn(item)}`, item] as const])));
  return keyed.size === list.length ? keyed : undefined;
}

/** What has another place among those that stay. */
function placedApart(old: ReadonlyMap<string, Json>, now: ReadonlyMap<string, Json>, path: string[]): Change[] {
  const before = [...old.keys()].filter((key) => now.has(key));
  const after = [...now.keys()].filter((key) => old.has(key));
  return after.flatMap((key, i) => (before[i] === key ? [] : [{ path: [...path, key], kind: 'place' as const }]));
}

function changesOf(base: Json | undefined, next: Json | undefined, path: string[] = []): Change[] {
  if (base !== undefined && next !== undefined && same(base, next)) return [];
  const isContainer = base === undefined && CONTAINERS.has(path.at(-1) ?? '') && !CONTAINERS.has(path.at(-2) ?? '');
  const before = isContainer ? (Array.isArray(next) ? [] : {}) : base;
  if (Array.isArray(before) && Array.isArray(next)) {
    const [old, now] = [keyedOf(before), keyedOf(next)];
    if (old && now) return [...[...new Set([...old.keys(), ...now.keys()])].flatMap((key) => changesOf(old.get(key), now.get(key), [...path, key])), ...(ORDERED.has(path.at(-1) ?? '') ? placedApart(old, now, path) : [])];
    const left = [...before];
    const added = next.filter((item) => {
      const at = left.findIndex((other) => same(other, item));
      if (at >= 0) left.splice(at, 1);
      return at < 0;
    });
    const stays = (item: Json, gone: readonly Json[]): boolean => !gone.some((other) => same(other, item));
    const [order, later] = [before.filter((item) => stays(item, left)), next.filter((item) => stays(item, added))];
    const moved = order.length === later.length ? order.filter((item, i) => !same(item, later[i] ?? null)) : [];
    return [...left.map((value): Change => ({ path, kind: 'drop', value })), ...added.map((value): Change => ({ path, kind: 'add', value })), ...moved.map((value): Change => ({ path, kind: 'move', value }))];
  }
  if (before !== undefined && next !== undefined && isObject(before) && isObject(next)) {
    return [...new Set([...Object.keys(before), ...Object.keys(next)])].flatMap((key) => changesOf(Object.hasOwn(before, key) ? before[key] : undefined, Object.hasOwn(next, key) ? next[key] : undefined, [...path, key]));
  }
  return [next === undefined ? { path, kind: 'remove', ...(base === undefined ? {} : { value: base }) } : { path, kind: 'set', value: next }];
}

/** The first difference between two files, as a file says them. */
const differs = (a: JsonObject, b: JsonObject): Change | undefined => changesOf(plain(a), plain(b))[0];

const startsWith = (path: readonly string[], start: readonly string[]): boolean => start.every((part, i) => path[i] === part);
const isItem = ({ kind }: Change): boolean => kind === 'add' || kind === 'drop' || kind === 'move';

/** The object that a change of a governor touches. */
function scopeOf({ path }: Change): string[] | undefined {
  const at = path.findIndex((part) => GOVERNORS.has(part));
  return at < 0 ? undefined : path.slice(0, at);
}

/** The names that a change takes away, those of one thing together: what another person says about it may go with it. */
function goneWith({ path, kind, value }: Change): string[][] {
  const last = path.at(-1)?.replace(/^#/, '');
  if (kind === 'remove') return [...(last === undefined ? [] : [last]), ...idsIn(value)].map((name) => name.split('->'));
  if (kind !== 'drop' || value === undefined) return [];
  if (isObject(value) && typeof value.from === 'string' && typeof value.to === 'string') return [[value.from, value.to]];
  const name = nameIn(value) ?? (Array.isArray(value) && typeof value[0] === 'string' ? value[0] : undefined);
  return name === undefined ? [] : [[name]];
}

const idsIn = (value: Json | undefined): string[] => wordsOf(value ?? null, { ids: [], texts: [], lists: new Map() }).ids;
/** The ids of what is new. */
const madeBy = (changes: readonly Change[]): Set<string> => new Set(changes.flatMap(({ kind, value }) => (kind === 'set' || kind === 'add' ? idsIn(value) : [])));

/** Whether what `change` says is also touched by the others. */
function isShared(change: Change, own: readonly Change[], all: readonly Change[]): boolean {
  /* One deletes what another one moves: it stays, in its new place. */
  if (change.kind === 'remove' && all.some(({ kind, path }) => kind === 'place' && isDeepStrictEqual(path, change.path))) return true;
  const others = all.filter(({ kind }) => kind !== 'place');
  const gone = others.flatMap(goneWith);
  const said = `${change.path.join('/')} ${JSON.stringify(change.value ?? '')}`;
  if (gone.some((names) => names.every((name) => name !== '' && said.includes(name)))) return true;
  /* One deletes what this person gave another id: what says the new one may go with it. */
  const left = new Set(own.flatMap(goneWith).map((names) => names.join()));
  if (gone.some((names) => left.has(names.join())) && [...madeBy(own)].some((id) => id !== '' && said.includes(JSON.stringify(id)))) return true;
  /* What one takes out is read again while someone else names it. */
  const out = change.kind === 'remove' ? [change.path.at(-1) ?? '', ...(change.value !== undefined && isObject(change.value) ? Object.keys(change.value) : [])] : [];
  if (out.some((name) => others.some(({ value }) => JSON.stringify(value ?? '').includes(JSON.stringify(name))))) return true;
  return others.some((other) => {
    const scope = scopeOf(other);
    if (scope && startsWith(change.path, scope)) return true;
    if (isItem(change) && isItem(other) && isDeepStrictEqual(change.path, other.path)) {
      if (other.kind === 'move') return same(other.value ?? null, change.value ?? null);
      return other.kind === 'drop' && own.some((mine) => mine.kind === 'drop' && isDeepStrictEqual(mine.path, other.path) && same(mine.value ?? null, other.value ?? null));
    }
    return startsWith(change.path, other.path) || startsWith(other.path, change.path);
  });
}

function valueAt(doc: Json, path: readonly string[]): Json | undefined {
  return path.reduce<Json | undefined>((value, part) => {
    if (Array.isArray(value)) return value.find((item) => `#${nameIn(item)}` === part);
    return value !== undefined && isObject(value) && Object.hasOwn(value, part) ? value[part] : undefined;
  }, doc);
}

/** The ids that this person and another one gave at once to something new: one of the two gets another one, and what names it follows. */
const sharedIds = (own: readonly Change[], others: readonly Change[]): string[] => {
  const theirs = madeBy(others);
  return [...madeBy(own)].filter((id) => theirs.has(id)).sort((a, b) => a.length - b.length);
};

/** Equal but for the ids that had to be other ones: `n-2` for `n`. */
function sameButIds(a: Json | undefined, b: Json, ids: readonly string[]): boolean {
  if (a === undefined) return false;
  const old = (value: Json): Json => {
    if (typeof value === 'string') return ids.find((id) => value.startsWith(`${id}-`) && /^\d+(-\d+)*$/.test(value.slice(id.length + 1))) ?? value;
    if (Array.isArray(value)) return value.map(old);
    return isObject(value) ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, old(item)])) : value;
  };
  return same(old(a), old(b));
}

/** Whether something of its list is what this person made, with another id: the one it had is of someone else. */
function isRenamed(merged: JsonObject, { path, value }: Change, others: readonly Change[], ids: readonly string[]): boolean {
  const [name = '', list] = [path.at(-1), valueAt(merged, path.slice(0, -1))];
  if (!name.startsWith('#') || value === undefined || !isObject(value) || !Array.isArray(list)) return false;
  if (valueAt(merged, path) === undefined && !ids.includes(name.slice(1)) && !others.some((other) => other.path.at(-1) === name)) return false;
  return list.some((item) => isObject(item) && item.id !== value.id && sameButIds({ ...item, id: value.id ?? null }, value, ids));
}

/** One gives a series another name while another one changes something else in it: it has both. */
function isNamedAnew(got: Json | undefined, { path, value }: Change, own: readonly Change[], others: readonly Change[]): boolean {
  if (got === undefined || value === undefined || !isObject(got) || !isObject(value)) return false;
  const list = path.slice(0, -1);
  const olds = own.filter(({ kind, path: at }) => kind === 'remove' && at.length === path.length && startsWith(at, list));
  const apart = [...new Set([...Object.keys(got), ...Object.keys(value)])].filter((key) => !same(got[key] ?? null, value[key] ?? null));
  return apart.every((key) => olds.some((old) => others.some((other) => startsWith(other.path, [...old.path, key]))));
}

/** Two people gave actions to the same piece: they are in one tap. */
const isJoinedTap = (list: readonly Json[], value: Json | undefined): boolean =>
  isObject(value) && Array.isArray(value.actions) && list.some((tap) => isObject(tap) && tap.on === value.on && Array.isArray(tap.actions) && (value.actions as Json[]).every((action) => (tap.actions as Json[]).some((other) => same(other, action))));

/** `pages/#a/nodes/#b/label` without the names. */
const placeOf = (path: readonly string[]): string => path.map((part, i) => (part.startsWith('#') || CONTAINERS.has(path[i - 1] ?? '') ? '*' : part)).join('/');

/** The repair of the loop that the links of two people make takes one of them away. */
function closesLoop(links: Json | undefined, added: Json | undefined): boolean {
  if (!Array.isArray(links) || added === undefined || !isObject(added)) return false;
  const reached = new Set([added.to]);
  for (const from of reached) for (const link of links) if (isObject(link) && link.from === from) reached.add(link.to);
  return reached.has(added.from);
}

function lostIn(merged: JsonObject, base: JsonObject, versions: readonly JsonObject[]): Mismatch | undefined {
  const changes = versions.map((version) => changesOf(plain(base), plain(version)));
  for (const [i, own] of changes.entries()) {
    const others = changes.filter((_, n) => n !== i).flat();
    const ids = sharedIds(own, others);
    for (const change of own) {
      if (change.kind === 'move' || change.kind === 'place' || isShared(change, own, others)) continue;
      if (change.kind === 'add' && change.path.at(-1) === 'links' && closesLoop(valueAt(merged, change.path), change.value)) continue;
      const got = valueAt(merged, change.path);
      const list = Array.isArray(got) ? got : [];
      const isKept =
        change.kind === 'set' ? sameButIds(got, change.value ?? null, ids) || isRenamed(merged, change, others, ids) || isNamedAnew(got, change, own, others) :
        change.kind === 'remove' ? got === undefined || same(got, []) || same(got, {}) :
        change.kind === 'add' ? list.some((item) => sameButIds(item, change.value ?? null, ids)) || (change.path.at(-1) === 'taps' && isJoinedTap(list, change.value)) :
        others.some((other) => other.kind === 'add' && same(other.value ?? null, change.value ?? null)) || (valueAt(base, change.path) as Json[]).filter((item) => same(item, change.value ?? null)).length > 1 || !list.some((item) => same(item, change.value ?? null));
      if (isKept) continue;
      const verb = { set: 'a change', remove: 'a removal', add: 'a new item', drop: 'a removed item', move: 'a new place' }[change.kind];
      return {
        what: `${verb} that nobody else touches is lost in ${String(merged.type)}: ${placeOf(change.path)}`,
        expected: `person ${i + 1} at ${change.path.join('/')}: ${change.kind === 'remove' ? 'nothing' : change.kind === 'drop' ? `no ${show(change.value)}` : show(change.value)}`,
        got: show(got),
      };
    }
  }
  return undefined;
}

/* ---------- what the joined file must be ---------- */

function refusalOf(doc: JsonObject): string | undefined {
  try {
    checkDiagram(doc);
    return canRead(doc) ? undefined : 'canRead says no';
  } catch (error) {
    if (!(error instanceof z.ZodError)) return error instanceof Error ? error.message : String(error);
    return error.issues.slice(0, 2).map(({ path, message }) => `${path.map(String).join('.')} ${message}`).join(' | ');
  }
}

/** What writing the file as text and reading it again changes. */
function rewritten(doc: JsonObject): Mismatch | undefined {
  const { data, errors } = parseOak(toOak(doc));
  if (errors[0]) return { what: `the written text has an error: ${kindOf(errors[0].message)}`, expected: 'no error', got: errors[0].message };
  const change = differs(doc, data as JsonObject);
  if (!change) return undefined;
  return { what: `writing and reading again changes ${placeOf(change.path)}`, expected: show(valueAt(doc, change.path)), got: show(valueAt(data as JsonObject, change.path)) };
}

const PROTO = '__proto__';
const namesProto = ({ path, value }: Change): boolean => path.includes(PROTO) || JSON.stringify(value ?? '').includes(`"${PROTO}":`);

function joined(base: JsonObject, versions: readonly JsonObject[], late: boolean, order: number): Mismatch | undefined {
  for (const [i, version] of versions.entries()) {
    const [alone] = copiesOf(base, 1);
    if (!alone) continue;
    write(alone, base, version);
    const read = sync.readDoc(alone);
    const change = differs(version, read);
    const where = change && namesProto(change) ? 'what is named __proto__' : change && placeOf(change.path);
    if (change) return { what: `one person alone: the sync changes ${where}`, expected: `person ${i + 1}: ${show(valueAt(version, change.path))}`, got: show(valueAt(read, change.path)) };
  }
  const random = randomOf(order);
  const docs = copiesOf(base, versions.length);
  let isStill = true;
  for (const [i, doc] of docs.entries()) {
    write(doc, base, versions[i] ?? base);
    /* Late: the change of the next one is made when the changes before it already arrived. */
    if (late) isStill = join(docs, random) && isStill;
  }
  if (!join(docs, random) || !isStill) return { what: 'the copies never stop changing', expected: 'nothing more to put back', got: 'changes after 6 rounds' };
  const [merged = {}, ...rest] = docs.map((doc) => sync.readDoc(doc));
  const other = rest.find((read) => !isDeepStrictEqual(read, merged));
  if (other) {
    const path = differs(merged, other)?.path ?? [];
    return { what: `the copies end different at ${placeOf(path)}`, expected: show(valueAt(merged, path)), got: show(valueAt(other, path)) };
  }
  const refusal = refusalOf(merged);
  if (refusal !== undefined) {
    if (OVER_LIMIT.test(refusal)) return undefined;
    const [first = ''] = refusal.split(/ \| | ¿/);
    return { what: `the joined file cannot be read: ${kindOf(first.replace(/^\S+ /, ''))}`, expected: 'a right file', got: refusal };
  }
  /* A file that already changes when written alone is for another check. */
  if ([base, ...versions].every((doc) => !rewritten(doc))) {
    const text = rewritten(merged);
    if (text) return text;
  }
  const again = sync.readDoc(sync.docFromJson(merged));
  if (!same(again, merged)) return { what: 'the joined file changes when it is shared again', expected: show(merged), got: show(again) };
  /* What one of them left wrong alone is put right too, and that is no loss of the join. */
  return versions.every((version) => healDoc(version) === version) ? lostIn(merged, base, versions) : undefined;
}

function test({ base, people, order, late }: Input): Mismatch | undefined {
  const versions = people.map((calls) =>
    calls.reduce((doc, call) => {
      const next = applied(doc, call);
      return isRightDocument(next) ? next : doc;
    }, base),
  );
  return joined(base, versions, late, order);
}

/* ---------- the saved cases ---------- */

function testSaved({ about, base, versions, want = {}, size = {} }: Saved): Mismatch | undefined {
  const wrong = [base, ...versions].map(refusalOf).find((refusal) => refusal !== undefined);
  if (wrong !== undefined) return { what: `case "${about}" is not right any more`, expected: 'right files before the join', got: wrong };
  for (let order = 1; order <= 4; order++) {
    const late = order > 2;
    const found = joined(base, versions, late, order);
    const name = late ? `${about}, on a copy that is behind` : about;
    if (found) return { ...found, what: `${name}: ${found.what}` };
    const docs = copiesOf(base, versions.length);
    for (const [i, doc] of docs.entries()) {
      write(doc, base, versions[i] ?? base);
      if (late) join(docs, randomOf(order));
    }
    join(docs, randomOf(order));
    const merged = docs[0] ? sync.readDoc(docs[0]) : {};
    for (const [path, value] of Object.entries(want)) {
      const got = valueAt(merged, path.split('/'));
      if (!same(got ?? null, value)) return { what: `${name}: ${path}`, expected: show(value), got: show(got) };
    }
    for (const [path, count] of Object.entries(size)) {
      const got = valueAt(merged, path.split('/'));
      const length = typeof got === 'object' && got !== null ? Object.keys(got).length : 0;
      if (length !== count) return { what: `${name}: items of ${path}`, expected: show(count), got: `${length}: ${show(got)}` };
    }
  }
  return undefined;
}

const saved = (): Saved[] => savedCases('together').map(({ text }) => JSON.parse(text) as Saved);

const randomGroup = (name: string, focus: boolean, usual: number): CaseGroup<Input> => ({
  name,
  usual,
  long: usual * 10,
  make: (random) => inputOf(random, focus),
  test,
  accepts: ({ base, people, order }) => isRightDocument(base) && Array.isArray(people) && people.every(Array.isArray) && typeof order === 'number',
});

export const check: ReviewCheck = {
  name: 'together',
  about: 'Two or three people change the same file at once: all copies end equal, the file reads and nothing apart is lost.',
  run: async (review) => {
    review.note(`known limits, not counted: ${KNOWN_LIMITS.join('; ')}`);
    await review.each({ name: 'cases', ...casesFrom(saved()), test: testSaved, canShrink: false });
    await review.each(randomGroup('focused', true, 250));
    await review.each(randomGroup('any', false, 250));
  },
};
