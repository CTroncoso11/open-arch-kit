import * as Y from 'yjs';
import { ZodError, z } from 'zod';
import { COMMANDS, commandByName } from '../../src/commands/registry.js';
import { runCommand, type CommandCall } from '../../src/commands/run.js';
import type { Command, CommandCtx } from '../../src/commands/types.js';
import { RefError } from '../../src/diagram-ref.js';
import { unreadable } from '../../src/doc-text.js';
import { parseOak, toOak, type OakResult } from 'oak-format/engine/dsl/index.js';
import { isPagesData } from 'oak-format/engine/dsl/pages.js';
import { renderPagesHtml } from '../../src/live-pages.js';
import * as packs from 'oak-format/engine/model/four/pack.js';
import { isObject, type Json, type JsonObject } from 'oak-format/engine/model/model.js';
import { canRead, checkDiagram, readDiagram, wrongIn } from 'oak-format/engine/read-diagram.js';
import { renderDiagram } from 'oak-format/engine/render/index.js';
import { jsonSync, sameDoc, DOC_ROOT } from '../../src/sync/json-yjs.js';
import { HOSTILE_TEXTS, ODD_TEXTS, PROTOTYPE_NAMES } from 'oak-format/engine/test-utils/hostile.js';
import {
  DOCUMENT_TYPES, casesFrom, documentOf, formatsOf, hostileText, isRightDocument, oddText, partOf, savedCases,
  type Mismatch, type Random, type Review, type ReviewCheck,
} from './lib.js';

const CTX: CommandCtx = { boxes: {}, now: '2026-12-24T10:00:00.000Z', author: { name: 'Review', agent: true }, unreadable, refusal: wrongIn, packs };
/** Commands that write what the caller says, as is: the caller checks the file after them, so only their crashes count. */
const UNCHECKED = /^(raw_|replace$)/;
const CALLS_PER_CASE = 6;
/** Most arguments made at random are refused: another try finds some that do something. */
const TRIES = 25;

/* ---------- shared tests ---------- */

/** Keys in order and without what a writer does not write: undefined values, the usual `z: 0` of a piece and, with `bare`, empty lists and objects. */
function canonical(value: unknown, bare = false): string {
  const isEmpty = (item: unknown): boolean => bare && typeof item === 'object' && item !== null && Object.keys(item).length === 0;
  return JSON.stringify(value, (_, item: unknown) =>
    typeof item === 'object' && item !== null && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).filter(([key, child]) => !isEmpty(child) && !(key === 'z' && child === 0 && 'id' in item)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : item,
  ) ?? 'undefined';
}

/** A message without the names and numbers of its input, so the same fault has the same `what`. */
const generic = (message: string): string => message.replace(/"[^"]*"|«[^»]*»/g, '"…"').replace(/\d+/g, 'N').replace(/\s+/g, ' ').slice(0, 110);

/** The property where two values first part, to tell one fault from another. */
function keyApart(a: unknown, b: unknown, key = 'the root'): string {
  if (!isObject(a) || !isObject(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return key;
    const at = a.findIndex((item, i) => canonical(item, true) !== canonical(b[i], true));
    return at < 0 ? key : keyApart(a[at], b[at], key);
  }
  const names = [...new Set([...Object.keys(a), ...Object.keys(b)])];
  const found = names.find((name) => canonical(Object.getOwnPropertyDescriptor(a, name)?.value, true) !== canonical(Object.getOwnPropertyDescriptor(b, name)?.value, true));
  return found === undefined ? key : keyApart(Object.getOwnPropertyDescriptor(a, found)?.value, Object.getOwnPropertyDescriptor(b, found)?.value, /^\d/.test(found) ? key : found);
}

/** Two documents that should be the same one. */
const apart = (what: string, expected: unknown, got: unknown, bare = false): Mismatch => ({ what: `${what} (at ${keyApart(expected, got)})`, ...partOf(canonical(expected, bare), canonical(got, bare)) });

const refusalOf = (doc: unknown): ZodError | undefined => {
  try {
    checkDiagram(doc);
    return undefined;
  } catch (error) {
    if (error instanceof ZodError) return error;
    throw error;
  }
};

/** Errors point inside the text, and none of them is a crash of the reader. */
function readError(text: string, { errors }: OakResult): Mismatch | undefined {
  const lines = text.split('\n').length;
  for (const { line, col, endCol, message } of errors) {
    if (/Error interno|internal error/i.test(message)) return { what: `the reader breaks inside: ${generic(message)}`, expected: 'an error at its place', got: message };
    if (!(line >= 1 && line <= lines && col >= 1 && endCol >= col)) {
      return { what: `an error points outside the text: ${generic(message)}`, expected: `a line from 1 to ${lines}`, got: `${line}:${col}-${endCol} ${message}` };
    }
  }
  return undefined;
}

/** Writes what was read and reads it again: the same document, and the same text the second time. */
function writeAndReadAgain(data: unknown, bare = false): Mismatch | undefined {
  const written = toOak(data);
  const again = parseOak(written);
  const [error] = again.errors;
  if (error) return { what: `the written file is not read: ${generic(error.message)}`, expected: 'no errors', got: `${error.line}:${error.col} ${error.message}\n${written.split('\n')[error.line - 1] ?? ''}` };
  if (canonical(again.data, bare) !== canonical(data, bare)) return apart('reading the written file gives another document', data, again.data, bare);
  const rewritten = toOak(again.data);
  return rewritten === written ? undefined : { what: 'writing twice gives another text', ...partOf(written, rewritten) };
}

/**
 * Whatever the reader takes, the drawing takes. With `mayRefuse`, a plain `Error` with a message is a refusal of the
 * drawing (a line to a box that is not there), and only what a mistake in the code throws is a fault.
 */
async function draw(data: unknown, mayRefuse = false): Promise<Mismatch | undefined> {
  if (!canRead(data)) return undefined;
  try {
    if (isPagesData(data)) await renderPagesHtml(data, () => '');
    else await renderDiagram(readDiagram(data).spec);
    return undefined;
  } catch (error) {
    if (error instanceof RefError) return undefined;
    const { name, message } = error instanceof Error ? error : new Error(String(error));
    if (mayRefuse && name === 'Error') return undefined;
    return { what: `the drawing throws ${name}: ${generic(message)}`, expected: 'a drawing', got: message };
  }
}

async function testDocument(doc: JsonObject): Promise<Mismatch | undefined> {
  const written = parseOak(toOak(doc));
  return readError(toOak(doc), written) ?? writeAndReadAgain(doc, true) ?? writeAndReadAgain(written.data) ?? draw(doc);
}

async function testText(text: string): Promise<Mismatch | undefined> {
  const read = parseOak(text);
  const wrong = readError(text, read);
  if (wrong || read.errors.length > 0) return wrong;
  const refusal = refusalOf(read.data);
  for (const { path } of refusal?.issues ?? []) {
    const place = read.locate(path.filter((part) => typeof part !== 'symbol'));
    if (place && !(place.line >= 1 && place.line <= text.split('\n').length)) return { what: 'the place of a schema error is outside the text', expected: 'a line of the text', got: `line ${place.line}` };
  }
  return writeAndReadAgain(read.data) ?? draw(read.data, true);
}

/* ---------- documents and texts ---------- */

const textOf = (random: Random): typeof oddText => (random.chance(0.3) ? oddText : hostileText);

const SNIPPETS = [
  ...HOSTILE_TEXTS, ...ODD_TEXTS, ...PROTOTYPE_NAMES, '"""', '"', '\\', '[', ']', '[open]', '[x: 1]', ':', ',', '->', '-->', '@ 1,2', '#', '//', '0', '-1', '1e999', 'none', 'true', 'format 3', 'format 4', 'format 9', 'dataset', 'body', 'packet', 'columns', 'row',
  'on tap', 'step', 'animate', 'trace', 'scenario', 'endpoint', 'title', 'positions', 'shape', 'class', 'style', 'motion', 'color', 'value', 'template', 'transition', 'effect', 'run', 'package acme/marca 1', 'palette', '{{valor1}}', '[as: x]', 'zone', 'end', 'page', 'data', '  ', '\t', '\r', '{', '}',
] as const;

function mutate(random: Random, text: string): string {
  const lines = text.split('\n');
  for (let left = random.between(1, 4); left > 0; left--) {
    const at = random.below(lines.length);
    const line = lines[at] ?? '';
    const words = line.split(' ');
    const cut = random.below(line.length + 1);
    const change = random.below(8);
    if (change === 0) lines.splice(at, 1);
    else if (change === 1) lines.splice(at, 0, lines[random.below(lines.length)] ?? '');
    else if (change === 2) lines[at] = `${'  '.repeat(random.below(5))}${line.trimStart()}`;
    else if (change === 3) lines[at] = `${line.slice(0, cut)}${random.pick(SNIPPETS)}${line.slice(cut)}`;
    else if (change === 4) lines[at] = words.with(random.below(words.length), random.pick(SNIPPETS)).join(' ');
    else if (change === 5) lines[at] = line.slice(0, cut);
    else if (change === 6) lines.splice(at, 0, `${'  '.repeat(random.below(4))}${random.pick(SNIPPETS)} ${random.pick(SNIPPETS)}`);
    else lines[at] = `${line} ${random.pick(SNIPPETS)}`;
  }
  return lines.join('\n');
}

/* ---------- """ blocks ---------- */

const BLOCK_LINES = ['"""', '  """', 'a """', '""" b', '\\"""', '""""', '', '  ', 'x', '  con sangría', '# no es nota', '[a: 1]', 'row 1', '{', '\\', 'tab\taquí', '<b>', 'body b text """'] as const;
/** Lines that no diagram accepts, so the error has to be on them. */
const BAD_LINES = ['q "Q" sobra', 'q "sin cerrar', 'q "Q" [nada: 1]', 'q -> '] as const;

interface Block {
  [key: string]: Json;
  lines: string[];
  bad: string;
}

function testBlock({ lines, bad }: Block): Mismatch | undefined {
  const body = lines.join('\n');
  const data: JsonObject = { type: 'architecture', format: 3, bodies: { b: { format: 'text', text: body } }, nodes: [{ id: 'a', title: 'A' }], edges: [] };
  if (!isRightDocument(data)) return undefined;
  const wrong = writeAndReadAgain(data, true);
  if (wrong || bad === '') return wrong;
  const written = toOak(data).replace(/\n$/, '');
  const text = `${written}\n${bad}\n`;
  const line = written.split('\n').length + 1;
  const { errors } = parseOak(text);
  return errors.some((error) => error.line === line)
    ? undefined
    : { what: 'a wrong line after a """ block has no error on it', expected: `an error on line ${line}`, got: errors.length > 0 ? errors.map((error) => `${error.line}: ${error.message}`).join('; ') : 'no error' };
}

/* ---------- names ---------- */

const PLACES: Record<string, (name: string) => JsonObject> = {
  title: (name) => ({ nodes: [{ id: 'a', title: name }], edges: [] }),
  subtitle: (name) => ({ title: name, nodes: [{ id: 'a', title: 'A', stereotype: name, lines: [name] }], edges: [] }),
  id: (name) => ({ nodes: [{ id: name, title: 'A' }, { id: 'z', title: 'Z' }], edges: [{ from: name, to: 'z', label: name }] }),
  zone: (name) => ({ zones: [{ id: name, title: name, nodes: [{ id: 'a', title: 'A' }] }], nodes: [], edges: [] }),
  color: (name) => ({ colors: { [name]: '#101010' }, nodes: [{ id: 'a', title: 'A', fill: name }], edges: [] }),
  style: (name) => ({ styles: { [`.${name}`]: { fill: '#101010' } }, nodes: [{ id: 'a', title: 'A', class: name }], edges: [] }),
  packet: (name) => ({ packets: { [name]: { label: name, fields: [{ name, value: name }] } }, nodes: [{ id: 'a', title: 'A' }, { id: 'z', title: 'Z' }], edges: [{ from: 'a', to: 'z', carry: name }] }),
  dataset: (name) => ({ datasets: { [name]: { columns: [{ name: 'c', type: 'text' }], rows: [['1']] } }, nodes: [{ id: 'a', title: 'A', table: name }], edges: [] }),
  column: (name) => ({ datasets: { d: { columns: [{ name, type: 'text' }, { name: 'x', type: 'number' }], rows: [[name, 1]] } }, nodes: [{ id: 'a', title: 'A', table: 'd', show: [name] }], edges: [] }),
  body: (name) => ({ bodies: { [name]: { format: 'text', text: name } }, nodes: [{ id: 'a', title: 'A', endpoints: [{ id: name, method: 'GET', path: '/a', body: name }] }], edges: [] }),
  scenario: (name) => ({ scenarios: [{ id: name, title: name, steps: [{ label: name, actions: [{ do: 'show', on: ['a'] }] }] }], nodes: [{ id: 'a', title: 'A' }], edges: [] }),
  meter: (name) => ({ nodes: [{ id: 'a', title: 'A', meter: name, unit: name }], edges: [] }),
};

interface Named {
  [key: string]: Json;
  place: string;
  name: string;
  lang: string;
}

const NAMES: Named[] = Object.keys(PLACES).flatMap((place) => PROTOTYPE_NAMES.flatMap((name) => ['es', 'en'].map((lang) => ({ place, name, lang }))));

async function testName({ place, name, lang }: Named): Promise<Mismatch | undefined> {
  const make = PLACES[place];
  if (!make) return undefined;
  const data: JsonObject = { type: 'architecture', format: 3, lang, ...make(name) };
  const found = isRightDocument(data) ? await testDocument(data) : undefined;
  if (!isRightDocument(data)) refusalOf(data);
  return found && { ...found, what: `a ${place} named like a property of every object: ${found.what}` };
}

/* ---------- limits ---------- */

interface Limit {
  [key: string]: Json;
  what: string;
  text: string;
  isRight: boolean;
}

const many = (count: number, line: (i: number) => string): string => Array.from({ length: count }, (_, i) => line(i)).join('\n');

/* The numbers of the contract, written here again: a limit that changes in the code has to be seen. */
const COUNTED: readonly [string, number, (count: number) => string][] = [
  ['datasets', 20, (n) => many(n, (i) => `dataset d${i}\n  columns a\n  row 1`)],
  ['bodies', 100, (n) => many(n, (i) => `body b${i} text """\nx\n"""`)],
  ['colors', 100, (n) => many(n, (i) => `color c${i} "#101010"`)],
  ['columns', 30, (n) => `dataset d\n  columns ${Array.from({ length: n }, (_, i) => `c${i}`).join(', ')}`],
  ['rows', 500, (n) => `dataset d\n  columns a\n${many(n, (i) => `  row ${i}`)}`],
  ['endpoints', 12, (n) => `b "B"\n${many(n, (i) => `  endpoint e${i} GET /a`)}`],
  ['scenarios', 20, (n) => many(n, (i) => `scenario s${i}\n  step\n    hide a`)],
  ['bytes of a body', 65_536, (n) => `body b text """\n${'x'.repeat(n)}\n"""`],
];

const LIMITS_CASES: Limit[] = [
  ...COUNTED.flatMap(([what, max, make]) => [
    { what, text: `architecture format 3\na "A"\n${make(max)}\n`, isRight: true },
    { what, text: `architecture format 3\na "A"\n${make(max + 1)}\n`, isRight: false },
  ]),
  { what: 'nesting of zones', text: `architecture format 3\n${many(600, (i) => `${'  '.repeat(i)}zone z${i} "Z"`)}\n`, isRight: false },
  { what: 'nesting of blocks', text: `sequence format 3\n${many(600, (i) => `${'  '.repeat(i)}loop`)}\n${'  '.repeat(600)}a -> b\n`, isRight: false },
];

function testLimit({ what, text, isRight }: Limit): Mismatch | undefined {
  const started = performance.now();
  const read = parseOak(text);
  const wrong = readError(text, read);
  const refusal = read.errors[0]?.message ?? refusalOf(read.data)?.issues[0]?.message;
  const ms = performance.now() - started;
  if (wrong) return wrong;
  if (ms > 4000) return { what: `the limit of ${what} takes long`, expected: 'an answer in 4 s', got: `${Math.round(ms)} ms` };
  if (isRight) return refusal === undefined ? writeAndReadAgain(read.data) : { what: `${what} at the limit are refused`, expected: 'accepted', got: refusal };
  return refusal === undefined ? { what: `${what} over the limit are accepted`, expected: 'a refusal', got: 'accepted' } : undefined;
}

/* ---------- commands ---------- */

interface Schema {
  type?: string | string[];
  const?: Json;
  enum?: Json[];
  anyOf?: Schema[];
  oneOf?: Schema[];
  allOf?: Schema[];
  $ref?: string;
  $defs?: Record<string, Schema>;
  properties?: Record<string, Schema>;
  required?: string[];
  additionalProperties?: boolean | Schema;
  items?: Schema;
  prefixItems?: Schema[];
  minItems?: number;
  minimum?: number;
  maximum?: number;
}

const WORDS = ['x1', 'nuevo', 'constructor', 'toString', '__proto__', 'a.b', 'data', 'all', 'color', 'red', 'fade', '1', '', 'Hola "x"', '-> fin', '"""', 'true'] as const;
const REFERENCE = /^(id|ids|from|to|box|on|ref|refs|page|parent|name|item|key)?$/i;

const schemas = new Map<string, Schema>();
const schemaOf = (command: Command): Schema => {
  const known = schemas.get(command.name) ?? (z.toJSONSchema(command.args, { io: 'input', unrepresentable: 'any' }) as Schema);
  schemas.set(command.name, known);
  return known;
};

/** The names and texts that a document already has, for the arguments to point at something. */
function namesIn(value: Json, ids: string[] = [], texts: string[] = []): { ids: string[]; texts: string[] } {
  if (typeof value === 'string') texts.push(value);
  else if (Array.isArray(value)) for (const item of value) namesIn(item, ids, texts);
  else if (isObject(value)) {
    if (typeof value.id === 'string') ids.push(value.id);
    if (typeof value.from === 'string' && typeof value.to === 'string') ids.push(`${value.from}->${value.to}`);
    for (const [key, item] of Object.entries(value)) {
      texts.push(key);
      namesIn(item, ids, texts);
    }
  }
  return { ids, texts };
}

function argsOf(random: Random, command: Command, doc: JsonObject): Json {
  const root = schemaOf(command);
  const { ids, texts } = namesIn(doc);
  const word = (): string => random.pick(WORDS);
  const existing = (list: readonly string[]): string => (list.length > 0 ? random.pick(list) : word());
  const make = (schema: Schema | undefined, key: string, depth: number): Json => {
    if (key === 'diagram' && random.chance(0.8)) return documentOf(random, { type: random.pick(DOCUMENT_TYPES.filter((type) => type !== 'pages')), size: 2 });
    if (!schema || depth > 6) return word();
    if (schema.$ref) return make(schema.$defs?.[schema.$ref] ?? root.$defs?.[schema.$ref.split('/').at(-1) ?? ''] ?? root, key, depth + 1);
    if (schema.const !== undefined) return schema.const;
    if (schema.enum) return random.pick(schema.enum);
    const choices = schema.anyOf ?? schema.oneOf;
    if (choices) return make(random.pick(choices), key, depth + 1);
    if (schema.allOf) return make(schema.allOf[0], key, depth + 1);
    const type = Array.isArray(schema.type) ? random.pick(schema.type) : schema.type;
    if (type === 'string') return REFERENCE.test(key) ? (random.chance(0.75) ? existing(ids) : word()) : random.chance(0.6) ? word() : existing(texts);
    if (type === 'integer' || type === 'number') {
      const low = (schema.minimum ?? 0) > -1e6 ? (schema.minimum ?? 0) : 0;
      const high = (schema.maximum ?? 1e7) < 1e6 ? (schema.maximum ?? 300) : random.pick([3, 5, 300]);
      return random.between(low, Math.max(low, high));
    }
    if (type === 'boolean') return random.chance(0.5);
    if (type === 'null') return null;
    if (type === 'array') {
      if (schema.prefixItems) return schema.prefixItems.map((item) => make(item, key, depth + 1));
      return Array.from({ length: Math.max(schema.minItems ?? 0, random.between(0, 3)) }, () => make(schema.items, key, depth + 1));
    }
    if (type === 'object' || schema.properties) {
      const required = new Set(schema.required);
      const entries = Object.entries(schema.properties ?? {}).filter(([name]) => required.has(name) || random.chance(0.35)).map(([name, child]): [string, Json] => [name, make(child, name, depth + 1)]);
      const extra = schema.additionalProperties;
      if (typeof extra === 'object') for (let left = random.below(3); left > 0; left--) entries.push([existing(random.chance(0.5) ? texts : ids), Object.keys(extra).length > 0 ? make(extra, '', depth + 1) : random.pick([word(), random.below(100), true])]);
      return Object.fromEntries(entries);
    }
    return random.pick([word(), existing(texts), random.below(100), true]);
  };
  return make(root, 'args', 0);
}

interface Call {
  [key: string]: Json;
  name: string;
  args: Json;
}
interface Session {
  [key: string]: Json;
  /** Each call has to change the document: a refusal is a fault. */
  mustWork: boolean;
  doc: JsonObject;
  calls: Call[];
}

const pageIds = (doc: JsonObject): string[] => (Array.isArray(doc.pages) ? doc.pages.flatMap((page) => (isObject(page) && typeof page.id === 'string' ? [page.id] : [])) : []);
const viewOf = (doc: JsonObject, page: Json | undefined): JsonObject => {
  const found = Array.isArray(doc.pages) ? doc.pages.find((item) => isObject(item) && item.id === page) ?? doc.pages[0] : undefined;
  return isObject(found) && isObject(found.diagram) ? found.diagram : doc;
};
const fits = (command: Command, type: Json | undefined): boolean => !command.types || command.types.some((own) => own === type);

const isOfPages = ({ name }: Command): boolean => name.startsWith('page_');
/** Only the pages and their names, which are what these commands work with. */
const pageList = (doc: JsonObject): JsonObject => ({ pages: pageIds(doc).map((id) => ({ id })) });

/** Boxes in a row for all that has an id, as a drawing would give them. */
const ctxFor = (view: JsonObject): CommandCtx => ({ ...CTX, boxes: Object.fromEntries(namesIn(view).ids.map((id, i) => [id, { x: i * 180, y: (i % 3) * 90, w: 120, h: 60 }])) });

const callFor = ({ name, args, page }: Call): CommandCall => ({ name, args, ...(typeof page === 'string' ? { page } : {}) });

/** A document and some commands for it, each made from what the one before left. The first command goes through the registry in order. */
function sessionOf(random: Random, index: number): Session {
  const first = COMMANDS[index % COMMANDS.length] as Command;
  const types = DOCUMENT_TYPES.filter((type) => type !== 'pages' && fits(first, type));
  const type = isOfPages(first) || (random.chance(0.15) && first.scope === 'file') ? 'pages' : random.pick(types);
  const doc = documentOf(random, { type, ...(random.chance(0.6) && formatsOf(type).includes(3) ? { format: random.pick([3, 4]) } : {}), size: 3 });
  const calls: Call[] = [];
  let current = doc;
  for (let i = 0; i < CALLS_PER_CASE; i++) {
    const pages = pageIds(current);
    const page = pages.length > 0 && random.chance(0.7) ? random.pick(pages) : undefined;
    const view = viewOf(current, page);
    const command = i === 0 ? first : random.pick(COMMANDS.filter((item) => fits(item, view.type) && !UNCHECKED.test(item.name)));
    const tries = random.chance(0.75) ? TRIES : 1;
    let call: Call | undefined;
    try {
      let next: JsonObject | undefined;
      for (let attempt = 0; attempt < tries && !next; attempt++) {
        call = { name: command.name, args: argsOf(random, command, isOfPages(command) ? pageList(current) : view), ...(page === undefined ? {} : { page }) };
        next = runCommand(current, callFor(call), ctxFor(view)).doc;
      }
      if (call) calls.push(call);
      if (next && isRightDocument(next)) current = next;
    } catch {
      if (call) calls.push(call);
      break;
    }
  }
  return { mustWork: false, doc, calls };
}

const sync = jsonSync(Y);

/** The undo of the shared editor gives back the document the command got. */
function testUndo(before: JsonObject, after: JsonObject): Mismatch | undefined {
  const shared = sync.docFromJson(before);
  sync.ensureContainers(shared);
  const history = new Y.UndoManager(shared.getMap(DOC_ROOT), { trackedOrigins: new Set(['review']), captureTimeout: 0 });
  shared.transact(() => sync.applyChanges(shared.getMap(DOC_ROOT), before, after), 'review');
  const applied = sync.readDoc(shared);
  if (!sameDoc(applied, after)) return apart('the shared document does not get the change', after, applied);
  history.undo();
  const undone = sync.readDoc(shared);
  return sameDoc(undone, before) ? undefined : apart('undo does not give back the document', before, undone);
}

async function testStillDrawn(before: JsonObject, after: JsonObject): Promise<Mismatch | undefined> {
  const found = await draw(after);
  return found && !(await draw(before)) ? found : undefined;
}

/** A refusal, or a file that its writer writes and its reader reads. */
async function testSession({ doc, calls, mustWork = false }: Session, ran?: Set<string>): Promise<Mismatch | undefined> {
  let current = doc;
  for (const call of calls) {
    if (!isObject(call) || typeof call.name !== 'string' || !commandByName(call.name)) continue;
    const before = canonical(current);
    const given = current;
    const { doc: next, refused } = runCommand(given, callFor(call), ctxFor(viewOf(given, call.page)));
    const fault = (found: Mismatch): Mismatch => ({ ...found, what: `${call.name}: ${found.what}` });
    const leaked = Object.keys(Object.prototype);
    if (leaked.length > 0) {
      for (const key of leaked) Reflect.deleteProperty(Object.prototype, key);
      return fault({ what: 'writes in the prototype of every object', expected: 'nothing', got: leaked.join(', ') });
    }
    if (mustWork && !next) return fault({ what: 'does not do what it has to', expected: `a change with ${JSON.stringify(call.args)}`, got: refused ?? 'no change' });
    if (canonical(given) !== before) return fault({ what: 'changes the document it gets', ...partOf(before, canonical(given)) });
    if (refused !== undefined && next) return fault({ what: 'refuses and also gives a document', expected: 'no document', got: refused });
    if (!next) continue;
    ran?.add(call.name);
    const refusal = refusalOf(next);
    if (refusal) {
      if (UNCHECKED.test(call.name)) continue;
      const [issue] = refusal.issues;
      return fault({ what: `leaves a file the check refuses: ${generic(issue?.message ?? '')}`, expected: 'a refusal, or a right file', got: refusal.issues.slice(0, 3).map((item) => `${item.path.join('.')}: ${item.message}`).join('; ') });
    }
    const lost = writeAndReadAgain(next, true) ?? testUndo(given, next);
    if (lost) return lost;
    const found = UNCHECKED.test(call.name) ? undefined : await testStillDrawn(given, next);
    if (found) return fault(found);
    current = next;
  }
  return undefined;
}

/* ---------- the check ---------- */

async function run(review: Review): Promise<void> {
  const saved = savedCases('hostile');
  const texts = saved.filter(({ name }) => name.endsWith('.oak'));
  const sessions = saved.filter(({ name }) => name.endsWith('.json'));

  await review.each({
    name: 'saved-texts',
    ...casesFrom(texts.map(({ text }) => text.replaceAll('\r', ''))),
    canShrink: false,
    test: async (text) => {
      const read = parseOak(text);
      const [error] = read.errors;
      if (error) return { what: `a saved case is not read: ${generic(error.message)}`, expected: 'no errors', got: `${error.line}:${error.col} ${error.message}` };
      const refusal = refusalOf(read.data);
      if (refusal) return { what: `a saved case is refused: ${generic(refusal.issues[0]?.message ?? '')}`, expected: 'accepted', got: refusal.message.slice(0, 400) };
      return testText(text);
    },
  });
  await review.each({ name: 'saved-commands', ...casesFrom(sessions.map(({ text }) => JSON.parse(text) as Session)), canShrink: false, test: (session) => testSession(session) });
  await review.each({ name: 'names', ...casesFrom(NAMES), canShrink: false, test: testName });
  await review.each({ name: 'limits', ...casesFrom(LIMITS_CASES), canShrink: false, test: testLimit });
  await review.each({
    name: 'blocks',
    usual: 300,
    long: 5000,
    make: (random): Block => ({ lines: Array.from({ length: random.between(1, 6) }, () => random.pick(random.chance(0.8) ? BLOCK_LINES : SNIPPETS)).flatMap((line) => line.split(/\r?\n|\r/)), bad: random.pick(BAD_LINES) }),
    test: testBlock,
    accepts: (block) => Array.isArray(block.lines) && block.lines.every((line) => typeof line === 'string' && !line.includes('\n')) && (block.bad === '' || BAD_LINES.some((bad) => bad === block.bad)),
  });

  const ran = new Set<string>();
  await review.each({
    name: 'commands',
    usual: COMMANDS.length * 10,
    long: COMMANDS.length * 60,
    make: sessionOf,
    test: (session) => testSession(session, ran),
    accepts: (session) => Array.isArray(session.calls) && isObject(session.doc) && isRightDocument(session.doc),
    ending: '.json',
  });
  const idle = COMMANDS.filter(({ name }) => !ran.has(name)).map(({ name }) => name);
  if (ran.size > 0 && idle.length > 0) review.note(`commands: ${COMMANDS.length - idle.length} of ${COMMANDS.length} changed a document; the others were only refused or did nothing: ${idle.join(', ')}`);

  await review.each({
    name: 'documents',
    usual: 1000,
    long: 6000,
    make: (random, index) => {
      const type = DOCUMENT_TYPES[index % DOCUMENT_TYPES.length] ?? 'flow';
      const formats = formatsOf(type);
      return documentOf(random, { type, format: formats[Math.floor(index / DOCUMENT_TYPES.length) % formats.length] ?? 3, text: textOf(random) });
    },
    test: testDocument,
    accepts: isRightDocument,
  });
  await review.each({
    name: 'texts',
    usual: 3000,
    long: 30_000,
    make: (random) => mutate(random, toOak(documentOf(random, { text: textOf(random), size: 3 }))),
    test: testText,
  });
}

export const check: ReviewCheck = {
  name: 'hostile',
  about: 'Generated and mutated files, hostile names, limits and every command: read, write, draw and undo.',
  run,
};
