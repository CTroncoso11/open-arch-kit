import { findNodeAtLocation } from 'jsonc-parser';
import { parseOak } from 'oak-format/engine/dsl/index.js';
import { ALL_DEFINITION_KEYS, formatOf } from 'oak-format/engine/model/look/definitions.js';
import { LineIndex, parseSource } from 'oak-format/engine/source-map.js';
import { isRefusal, resolveRef, targetRef, visits, type Target, type Visit } from '../commands/index.js';
import { isObject, isPagesDoc, joinPath, objectAt, pagesOf, parsePath, type JsonObject } from '../model/index.js';
import type { WorkingCopy } from './copy.js';
import { names } from './request-words.js';
import type { DocFormat } from '../sync/json-yjs.js';

/** More of one kind do not help to understand a diagram: the rest is read by ranges of lines. */
const MAX_OF_A_KIND = 200;
const KIND_LETTERS = 3_000;
const LABEL_MAX = 48;

/** Lists inside of an element, or of what plays, whose items no request names. The `actions` of a git graph are its own list. */
const INNER: ReadonlySet<string> = new Set(['attributes', 'methods', 'columns', 'rows', 'fields', 'calls', 'on', 'via', 'actions', 'then', 'frames', 'seen']);
/** What plays or is defined has its own lines in the outline. */
const APART: readonly string[] = [...ALL_DEFINITION_KEYS, 'animate', 'scenarios', 'traces', 'taps'];

const short = (text: string): string => {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > LABEL_MAX ? `${line.slice(0, LABEL_MAX)}…` : line;
};

function labelText(element: JsonObject): string {
  const label = [element.label, element.title, element.name, element.text, element.message].find((value) => typeof value === 'string' && value !== '');
  return typeof label === 'string' ? ` "${short(label)}"` : '';
}

const isEdge = ({ obj }: Visit): boolean => typeof obj.from === 'string' && typeof obj.to === 'string';

const refOf = (visit: Visit): string => {
  const { obj, path } = visit;
  if (isEdge(visit)) return `${String(obj.from)}->${String(obj.to)}`;
  return typeof obj.id === 'string' ? obj.id : path;
};

const isElement = (visit: Visit): boolean => {
  const [root = '', ...inside] = parsePath(visit.path);
  if ((INNER.has(visit.container) && inside.length > 1) || APART.includes(String(root))) return false;
  return isEdge(visit) || typeof visit.obj.id === 'string' || labelText(visit.obj) !== '';
};

/** How many of them fit in the letters of a kind. */
function countIn(all: readonly string[]): number {
  let letters = 0;
  const cut = all.findIndex((one) => (letters += one.length + 2) > KIND_LETTERS);
  return Math.min(cut < 0 ? all.length : Math.max(1, cut), MAX_OF_A_KIND);
}

function elementGroups(doc: JsonObject): string[] {
  const groups = new Map<string, string[]>();
  for (const visit of visits(doc)) {
    if (!isElement(visit)) continue;
    groups.set(visit.container, [...(groups.get(visit.container) ?? []), `${refOf(visit)}${labelText(visit.obj)}`]);
  }
  return [...groups].map(([kind, all]) => {
    const shown = countIn(all);
    const rest = all.length - shown;
    return `${kind} (${all.length}): ${all.slice(0, shown).join(', ')}${rest > 0 ? `, … and ${rest} more` : ''}`;
  });
}

const namesIn = (value: unknown): string[] => (isObject(value) ? Object.keys(value) : []);

const definitionLines = (owner: JsonObject): string[] => {
  const found = ALL_DEFINITION_KEYS.flatMap((key) => {
    const names = namesIn(owner[key]);
    return names.length > 0 ? [`${key}: ${names.join(', ')}`] : [];
  });
  return found.length > 0 ? [`definitions · ${found.join(' · ')}`] : [];
};

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function playLines(doc: JsonObject): string[] {
  const steps = isObject(doc.animate) ? listOf(doc.animate.steps).length : 0;
  const scenarios = listOf(doc.scenarios).flatMap((one) => (isObject(one) && typeof one.id === 'string' ? [one.id] : []));
  return [...(isObject(doc.animate) ? [`animation: ${steps} steps`] : []), ...(scenarios.length > 0 ? [`scenarios: ${scenarios.join(', ')}`] : [])];
}

const headOf = (doc: JsonObject): string => `type: ${typeof doc.type === 'string' ? doc.type : 'none'}${labelText({ title: doc.title ?? '' })}`;

const diagramLines = (doc: JsonObject): string[] => [headOf(doc), ...elementGroups(doc), ...definitionLines(doc), ...playLines(doc)];

function pageLines(file: JsonObject, copy: WorkingCopy, page: string | undefined): string[] {
  const view = copy.view(page);
  const shown = view && view.kind !== 'plain' ? view.page.id : undefined;
  const list = pagesOf(file).map(({ id, name, type, file: other }) => `- ${id} "${short(name)}" ${other === undefined ? `(${type ?? 'no type'})` : `(in the file ${other}, which is not here)`}${id === shown ? ' ← this one' : ''}`);
  return [headOf(file), ...definitionLines(file), `pages:`, ...list, ...(view?.kind === 'inline' ? [`page ${view.page.id}:`, ...diagramLines(view.doc)] : [])];
}

/** What a diagram has, without its text: enough to know which parts of it to read. */
export function outlineOf(copy: WorkingCopy, page?: string): string {
  const { data, text } = copy;
  const lines = `${lineCount(text)} lines, ${text.length} letters`;
  if (!data) return `The text cannot be read as a diagram. ${lines}.`;
  return [`format ${formatOf(data)} · ${lines}`, ...(isPagesDoc(data) ? pageLines(data, copy, page) : diagramLines(data))].join('\n');
}

const linesOf = (text: string): string[] => text.split(/\r?\n/);
export const lineCount = (text: string): number => linesOf(text.trimEnd()).length;

const indentOf = (line: string): number => (/^[ \t]*/.exec(line)?.[0] ?? '').replace(/\t/g, '    ').length;
const RAW_QUOTES = '"""';

/** The last line of what begins in a line of an `.oak`: what is inside of it goes more indented, or between its quotes. */
function blockEnd(lines: readonly string[], start: number): number {
  const own = indentOf(lines[start - 1] ?? '');
  let end = start;
  let isRaw = false;
  for (let n = start; n <= lines.length; n++) {
    const line = lines[n - 1] ?? '';
    if (n > start && !isRaw && line.trim() !== '' && indentOf(line) <= own) break;
    if (line.split(RAW_QUOTES).length % 2 === 0) isRaw = !isRaw;
    if (line.trim() !== '') end = n;
  }
  return end;
}

interface LineRange {
  from: number;
  to: number;
}

type Path = (string | number)[];
type Locate = (path: Path) => LineRange | undefined;

function locator(text: string, format: DocFormat): Locate {
  if (format === 'oak') {
    const { locate } = parseOak(text);
    const lines = linesOf(text);
    return (path) => {
      const from = locate(path)?.line;
      return from === undefined ? undefined : { from, to: blockEnd(lines, from) };
    };
  }
  const { tree } = parseSource(text);
  const index = new LineIndex(text);
  return (path) => {
    const node = tree && findNodeAtLocation(tree, path);
    return node && { from: index.range(node.offset, 1).line, to: index.range(node.offset + node.length - 1, 1).line };
  };
}

function pathOf(doc: JsonObject, target: Target): string | undefined {
  if (target.kind === 'part' || target.kind === 'comment') return target.path;
  if (target.kind === 'edge') return targetRef(doc, target);
  const id = target.kind === 'note' ? target.owner : target.id;
  return visits(doc).find(({ obj, container }) => obj.id === id && container !== 'comments' && (target.kind === 'shape') === (container === 'shapes'))?.path;
}

/** `critico` and `.critico` are the same style. */
function definitionPath(owner: JsonObject, name: string): Path | undefined {
  for (const key of ALL_DEFINITION_KEYS) {
    const known = namesIn(owner[key]).find((own) => own === name || own === `.${name}`);
    if (known !== undefined) return [key, known];
  }
  return undefined;
}

const NAMED_MAX = 12;
const NAME_MIN = 3;

/** The elements that some words name, by their id or by their whole label. */
export function namedIn(copy: WorkingCopy, words: string): string[] {
  const view = copy.view();
  if (!view || view.kind === 'file') return [];
  const isNamed = (name: unknown): boolean => typeof name === 'string' && name.trim().length >= NAME_MIN && names(words, name.trim());
  const found = visits(view.doc).filter((visit) => isElement(visit) && [visit.obj.id, visit.obj.label, visit.obj.title, visit.obj.name, visit.obj.text].some(isNamed));
  return [...new Set(found.map(refOf))].slice(0, NAMED_MAX);
}

/** The lines that have some words, with their numbers. */
export function linesWith(text: string, { from, to }: LineRange, words: string, room: number): { text: string; next?: number } {
  const wanted = words.toLowerCase();
  let out = '';
  for (const [i, line] of linesOf(text).slice(0, to).entries()) {
    const n = i + 1;
    if (n < from || !line.toLowerCase().includes(wanted)) continue;
    const written = `${n}| ${line}\n`;
    if (out.length + written.length > room) return out === '' ? { text: `${written.slice(0, room)}…\n`, next: n + 1 } : { text: out, next: n };
    out += written;
  }
  return { text: out };
}

/** Lines of a text with their numbers, as many as fit in `room` letters; `next` is the first one that did not. */
export function numbered(text: string, { from, to }: LineRange, room: number): { text: string; next?: number } {
  const lines = linesOf(text);
  const last = Math.min(to, lines.length);
  const width = String(last).length;
  let out = '';
  for (let n = from; n <= last; n++) {
    const line = `${String(n).padStart(width)}| ${lines[n - 1] ?? ''}\n`;
    if (out.length + line.length > room) return out === '' ? { text: `${line.slice(0, room)}…\n(This line has ${line.length} letters: use commands to change what is in it.)\n`, ...(n < last ? { next: n + 1 } : {}) } : { text: out, next: n };
    out += line;
  }
  return { text: out };
}

const edgesOf = (doc: JsonObject, id: string): Visit[] => visits(doc).filter((visit) => isEdge(visit) && isElement(visit) && (visit.obj.from === id || visit.obj.to === id));

interface LinesAsked {
  refs: readonly string[];
  /** Letters that the answer can have. */
  room: number;
  page?: string;
  /** Only the lines that write them: without their connections, and with no word of the ones that are not there. */
  isBrief?: boolean;
}

/** The lines that write some elements or definitions, and those of the connections of each one. */
export function elementLines(copy: WorkingCopy, format: DocFormat, { refs, room, page, isBrief = false }: LinesAsked): string {
  const { data, text } = copy;
  const view = copy.view(page);
  if (!data || !view || view.kind === 'file') return 'The text cannot be read as a diagram: read its lines.';
  const inFile = (path: Path): Path => (view.kind === 'inline' ? [...parsePath(view.path), ...path] : path);
  const locate = locator(text, format);
  let left = room;
  const shown = (title: string, path: Path): string => {
    if (left <= 0) return `${title}: there is no room here, read it alone\n`;
    const range = locate(path);
    if (!range) return `${title}: it has no line of its own (${joinPath(...path)})\n`;
    const { text: lines, next } = numbered(text, range, left);
    left -= lines.length;
    return `${title}:\n${lines}${next === undefined ? '' : `(cut: it goes on from line ${next} to ${range.to})\n`}`;
  };
  const one = (ref: string): string => {
    const target = resolveRef(view.doc, ref);
    if (isRefusal(target)) {
      const own = definitionPath(view.doc, ref);
      const shared = own === undefined ? definitionPath(data, ref) : undefined;
      if (own !== undefined) return shown(ref, inFile(own));
      if (shared !== undefined) return shown(ref, shared);
      return isBrief ? '' : `${ref}: ${target.refused}\n`;
    }
    const path = pathOf(view.doc, target);
    if (path === undefined || !objectAt(view.doc, path)) return `${ref}: it has no line of its own\n`;
    const edges = !isBrief && (target.kind === 'node' || target.kind === 'part') ? edgesOf(view.doc, ref) : [];
    return [shown(ref, inFile(parsePath(path))), ...edges.map((edge) => shown(`its connection ${refOf(edge)}`, inFile(parsePath(edge.path))))].join('');
  };
  return refs.map(one).join('');
}
