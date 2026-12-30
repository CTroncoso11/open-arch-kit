import { getLocation, parse } from 'jsonc-parser';
import {
  BODY_FORMATS,
  COLUMN_TYPES,
  COUNT_WITHS,
  HTTP_METHODS,
  METER_KINDS,
  PACKET_OPENS,
  TAP_HINTS,
  WRITE_PARTS,
  WRITE_WITHS,
  type Dataset,
} from 'oak-format/engine/model/data/types.js';
import { isCells } from 'oak-format/engine/model/data/cells.js';
import { HIDDEN, isPrivateName } from 'oak-format/engine/model/data/private.js';
import { QUERY_COLUMNS, QUERY_SORTS } from 'oak-format/engine/model/data/query-rules.js';
import { CHART_KINDS, NEW_CHART_KINDS } from 'oak-format/engine/dsl/vocab.js';
import { OWN_PREFIX } from 'oak-format/engine/model/icons/own.js';
import {
  ACTION_KINDS,
  FORMAT_2_ACTIONS,
  ARROW_MOTIONS,
  ARROW_SPEEDS,
  EASES,
  EDGE_LINES,
  EDGE_MARKERS,
  EDGE_ROUTES,
  EDGE_WEIGHTS,
  FIGURES,
  FONTS,
  PATTERNS,
  SHADOWS,
  SHOW_WITHS,
  TEXT_ALIGNS,
  TEXT_VALIGNS,
  TITLE_CASES,
  TITLE_PLACES,
  TRAVELS,
} from 'oak-format/engine/model/kinds.js';
import { definitionsFor, inOrder, NO_DEFINITIONS } from 'oak-format/engine/model/look/definitions.js';
import { FORMAT_DATA } from 'oak-format/engine/model/look/rules.js';
import { PAINT_KEYS } from 'oak-format/engine/model/look/resolve.js';
import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import { pagesOf, viewOf } from 'oak-format/engine/model/pages.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import { pieceIndex } from 'oak-format/engine/model/scene/targets.js';
import { PALETTE } from 'oak-format/engine/specs/color.js';
import { SHAPE_COLORS } from 'oak-format/engine/model/shapes.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { COLOR_LABEL } from '../ui/ColorSwatches';
import { rank, type CompletionContext, type CompletionItem } from './autocomplete';

/** What goes in a value of a JSON file that is a name of the file, or a word that only some keys take. */
type Field =
  | { kind: 'class'; taken: readonly string[] }
  | { kind: 'paint'; key: string }
  /** `own` are the movements of Oak that go there too. */
  | { kind: 'motion'; own: readonly string[] }
  | { kind: 'packet' }
  | { kind: 'icon' }
  | { kind: 'piece' }
  | { kind: 'words'; values: readonly string[] }
  /** The values of a property of a look that only takes some words. */
  | { kind: 'look'; key: string }
  | { kind: 'datasets' }
  | { kind: 'bodies' }
  | { kind: 'columns'; from: string | undefined }
  /** The data of a scenario, or those of all of them for a tap. */
  | { kind: 'caseData'; of: string | undefined }
  | { kind: 'metrics' }
  | { kind: 'chartKind' };

interface Place {
  field: Field;
  prefix: string;
}

const WORDS: Readonly<Record<string, readonly string[]>> = { ease: EASES, with: SHOW_WITHS };
const LOOK_WORDS: Readonly<Record<string, readonly string[]>> = {
  shadow: SHADOWS,
  line: EDGE_LINES,
  weight: EDGE_WEIGHTS,
  font: FONTS,
  align: TEXT_ALIGNS,
  valign: TEXT_VALIGNS,
  route: EDGE_ROUTES,
  start: EDGE_MARKERS,
  end: EDGE_MARKERS,
  speed: ARROW_SPEEDS,
  travel: TRAVELS,
  figure: FIGURES,
  titleCase: TITLE_CASES,
  titlePlace: TITLE_PLACES,
  pattern: PATTERNS,
  labelFont: FONTS,
};

function valueField(key: string | undefined, taken: readonly string[] = []): Field | undefined {
  if (key === undefined) return undefined;
  if (key === 'class') return { kind: 'class', taken };
  if (PAINT_KEYS.some((k) => k === key)) return { kind: 'paint', key };
  if (key === 'motion') return { kind: 'motion', own: ARROW_MOTIONS };
  if (key === 'carry') return { kind: 'packet' };
  if (key === 'icon') return { kind: 'icon' };
  if (Object.hasOwn(LOOK_WORDS, key)) return { kind: 'look', key };
  return Object.hasOwn(WORDS, key) ? { kind: 'words', values: WORDS[key] ?? [] } : undefined;
}

const words = (values: readonly string[]): Field => ({ kind: 'words', values });

function formatOf(file: JsonObject | undefined): number {
  return typeof file?.format === 'number' ? file.format : 1;
}

const hasData = (file: JsonObject | undefined): boolean => formatOf(file) >= FORMAT_DATA;

function datasetOf(definitions: Definitions, name: string | undefined): Dataset | undefined {
  const sets = definitions.datasets;
  if (name === undefined || sets === undefined || !Object.hasOwn(sets, name)) return undefined;
  return sets[name];
}

/** The columns of a table, or those of all of them, each name once. */
function columnItems(definitions: Definitions, from: string | undefined): CompletionItem[] {
  const sets = from === undefined ? Object.values(definitions.datasets ?? {}) : [datasetOf(definitions, from)];
  const items = new Map<string, CompletionItem>();
  for (const { name, type } of sets.flatMap((set) => set?.columns ?? [])) if (!items.has(name)) items.set(name, { value: name, hint: type });
  return [...items.values()];
}

/** What a key of a query takes. */
function queryField(key: string, from: string | undefined): Field | undefined {
  if (key === 'from') return { kind: 'datasets' };
  if (key === 'sort') return words(QUERY_SORTS);
  return key === 'steps' || QUERY_COLUMNS.some((column) => column === key) ? { kind: 'columns', from } : undefined;
}

/** How an action brings or takes something. */
function withField(action: string | undefined): Field | undefined {
  if (action === 'count') return words(COUNT_WITHS);
  if (action === 'write') return words(WRITE_WITHS);
  return action === 'show' || action === 'hide' ? words(SHOW_WITHS) : undefined;
}

const OPEN_STRING = /"([^"\\\n]*)$/;

function atPath(root: JsonObject | undefined, path: readonly (string | number)[]): unknown {
  let cur: unknown = root;
  for (const step of path) {
    if (typeof step === 'number') {
      if (!Array.isArray(cur)) return undefined;
      cur = cur[step];
    } else {
      if (!isObject(cur)) return undefined;
      cur = cur[step];
    }
  }
  return cur;
}

/** The values of an action in JSON. `path`: its place in the file. */
function actionValue(key: string, action: unknown, file: JsonObject | undefined, path: readonly (string | number)[]): Field | undefined {
  const kind = isObject(action) && typeof action.do === 'string' ? action.do : '';
  if (key === 'packet') return { kind: 'packet' };
  if (key === 'motion') return { kind: 'motion', own: [] };
  if (key === 'do') return words(ACTION_KINDS);
  if (key === 'part') return words(WRITE_PARTS);
  if (key === 'with') return withField(kind);
  if (key === 'data' && kind === 'value') {
    if (path.includes('taps')) return { kind: 'caseData', of: undefined };
    const scenario = atPath(file, path.slice(0, path.indexOf('scenarios') + 2));
    return path.includes('scenarios') && isObject(scenario) && typeof scenario.id === 'string' ? { kind: 'caseData', of: scenario.id } : undefined;
  }
  if (key === 'data') return kind === 'insert' || kind === 'update' || kind === 'delete' || kind === 'select' ? { kind: 'datasets' } : undefined;
  if (key === 'follow') return { kind: 'packet' };
  return ['on', 'path', 'from', 'to'].includes(key) ? { kind: 'piece' } : undefined;
}

/** The kinds of chart that a file of this format takes; all of them while it does not say its format. */
const chartKinds = (file: JsonObject | undefined): readonly string[] => (file?.format === undefined || hasData(file) ? CHART_KINDS : CHART_KINDS.filter((kind) => !NEW_CHART_KINDS.some((fresh) => fresh === kind)));

/** `holder` is the key of the object `owner`, where `key` is. */
function jsonField(key: string, file: JsonObject | undefined, path: readonly (string | number)[], owner: unknown, holder: string | number | undefined): Field | undefined {
  if (!hasData(file)) return undefined;
  const textOf = (name: string): string | undefined => (isObject(owner) && typeof owner[name] === 'string' ? owner[name] : undefined);
  if (key === 'hint') return words(TAP_HINTS);
  if (key === 'meterAs') return words(METER_KINDS);
  if (key === 'open') return words(PACKET_OPENS);
  if (key === 'format' && path.includes('bodies')) return words(BODY_FORMATS);
  if (key === 'type' && path.includes('datasets') && path.includes('columns')) return words(COLUMN_TYPES);
  if (key === 'method' && path.includes('endpoints')) return words(HTTP_METHODS);
  if (key === 'chart' || (key === 'kind' && file?.type === 'chart' && path.length === 1)) return { kind: 'chartKind' };
  if (key === 'table') return { kind: 'datasets' };
  if (key === 'body') return { kind: 'bodies' };
  if (key === 'meter') return { kind: 'metrics' };
  if (key === 'show' && textOf('table') !== undefined) return { kind: 'columns', from: textOf('table') };
  if (holder === 'heat') {
    if (key === 'data') return { kind: 'datasets' };
    if (key === 'metric' || key === 'on' || key === 'time') return { kind: 'columns', from: textOf('data') };
  }
  // The `data` of a scenario has names of its own.
  if (holder === 'data' && !path.includes('scenarios')) return queryField(key, textOf('from'));
  if ((path.includes('taps') || path.at(-3) === 'seen') && key === 'on') return { kind: 'piece' };
  if (path.includes('traces') && (key === 'from' || key === 'to')) return { kind: 'piece' };
  return undefined;
}

function jsonPlace(text: string, at: number, file: JsonObject | undefined): Place | undefined {
  const prefix = OPEN_STRING.exec(text.slice(0, at))?.[1];
  if (prefix === undefined) return undefined;
  const { path, isAtPropertyKey, previousNode } = getLocation(text, at);
  if (isAtPropertyKey || previousNode?.type !== 'string') return undefined;
  const index = path.at(-1);
  const inList = typeof index === 'number';
  const key = inList ? path.at(-2) : index;
  const parentPath = inList ? path.slice(0, -2) : path.slice(0, -1);
  const parent = atPath(file, parentPath);
  if (path.includes('actions')) {
    const field = actionValue(typeof key === 'string' ? key : '', parent, file, path);
    if (field) return { field, prefix };
  }
  if (typeof key === 'string') {
    const field = jsonField(key, file, path, parent, parentPath.at(-1));
    if (field) return { field, prefix };
  }
  if (inList && key !== 'class') return undefined;
  const list = inList ? /\[([^\][]*)$/.exec(text.slice(0, at - prefix.length - 1))?.[1] : undefined;
  const field = valueField(typeof key === 'string' ? key : undefined, [...(list ?? '').matchAll(/"([^"]*)"/g)].map((m) => m[1] ?? ''));
  return field && (field.kind !== 'icon' || prefix.startsWith('own')) ? { field, prefix } : undefined;
}

/** What the text says so far: the reader goes on after a mistake, and there is one while a name is being typed. */
function roughFile(text: string): JsonObject | undefined {
  const data: unknown = parse(text);
  return isObject(data) ? data : undefined;
}

function pageAt(file: JsonObject, text: string, at: number): string | undefined {
  if (file.type !== 'pages') return undefined;
  const step = getLocation(text, at).path[1];
  return pagesOf(file).find((p) => p.index === step)?.id;
}

const TAIL = /^([^"\\\n]*)("?)/;

const colorItems = (key: string, { colors }: Definitions, hasFormat: boolean): CompletionItem[] => [
  ...Object.entries(colors).map(([value, hint]) => ({ value, hint })),
  ...(hasFormat || key === 'color' || key === 'textColor' ? SHAPE_COLORS.map((value) => ({ value, hint: `${COLOR_LABEL[value]} · ${PALETTE[value]}` })) : []),
];

function pieceItems(file: JsonObject | undefined, page: string | undefined, { format }: Definitions): CompletionItem[] {
  const view = file && viewOf(file, page);
  const pieces = view && view.kind !== 'file' ? pieceIndex(view.doc, format) : undefined;
  return (pieces?.ids ?? []).map((value) => {
    const { label, title, text } = pieces?.piece(value)?.element ?? {};
    return { value, hint: [label, title, text].find((name) => typeof name === 'string')?.toString() ?? '' };
  });
}

function metricNames(file: JsonObject | undefined, page: string | undefined): string[] {
  const view = file && viewOf(file, page);
  if (!view || view.kind === 'file') return [];
  const pieces = pieceIndex(view.doc);
  const out: string[] = [];
  for (const id of pieces.ids) {
    const meter = pieces.piece(id)?.element.meter;
    if (typeof meter === 'string' && !out.includes(meter)) out.push(meter);
  }
  return out;
}

/** The data of a scenario of the page, or of all of them, each name once. */
function caseDataItems(of: string | undefined, file: JsonObject | undefined, page: string | undefined): CompletionItem[] {
  const view = file && viewOf(file, page);
  if (!view || view.kind === 'file') return [];
  const items = new Map<string, CompletionItem>();
  for (const { id, data } of objects(view.doc.scenarios)) {
    if ((of !== undefined && id !== of) || !isCells(data)) continue;
    for (const [value, cell] of Object.entries(data)) if (!items.has(value)) items.set(value, { value, hint: isPrivateName(value) ? HIDDEN : String(cell) });
  }
  return [...items.values()];
}

/** The actions that a file of an older format does not take. */
const NEWER: ReadonlySet<string> = new Set(ACTION_KINDS.filter((kind) => !FORMAT_2_ACTIONS.some((known) => known === kind)));

function itemsOf(field: Field, file: JsonObject | undefined, page: string | undefined): CompletionItem[] {
  const definitions = file ? definitionsFor(file, page) : NO_DEFINITIONS;
  const hasFormat = file?.format !== undefined;
  if (field.kind === 'paint') return colorItems(field.key, definitions, hasFormat);
  if (field.kind === 'motion') {
    const names = Object.entries(definitions.motions ?? {}).map(([value, { durationMs }]) => ({ value, hint: `${durationMs} ms` }));
    return [...names, ...(hasFormat || field.own.length > 1 ? field.own.map((value) => ({ value, hint: '' })) : [])];
  }
  // The `start` and `end` of a task are dates.
  if (field.kind === 'look') return file?.type === 'gantt' ? [] : (LOOK_WORDS[field.key] ?? []).map((value) => ({ value, hint: '' }));
  if (field.kind === 'chartKind') return chartKinds(file).map((value) => ({ value, hint: '' }));
  if (!hasFormat) return [];
  if (field.kind === 'class') {
    return inOrder(definitions.styles).flatMap(([selector, { order: _, ...look }]) => {
      const name = selector.slice(1);
      return selector.startsWith('.') && !field.taken.includes(name) ? [{ value: name, hint: Object.keys(look).join(', ') }] : [];
    });
  }
  if (field.kind === 'words') return field.values.filter((word) => hasData(file) || !NEWER.has(word)).map((value) => ({ value, hint: '' }));
  if (field.kind === 'packet') return Object.entries(definitions.packets ?? {}).map(([value, { label = '' }]) => ({ value, hint: label }));
  if (field.kind === 'icon') return Object.keys(definitions.icons ?? {}).map((name) => ({ value: `${OWN_PREFIX}${name}`, hint: '' }));
  if (field.kind === 'piece') return pieceItems(file, page, definitions);
  if (!hasData(file)) return [];
  if (field.kind === 'datasets') return Object.entries(definitions.datasets ?? {}).map(([value, set]) => ({ value, hint: typeof set.title === 'string' ? set.title : '' }));
  if (field.kind === 'bodies') return Object.entries(definitions.bodies ?? {}).map(([value, body]) => ({ value, hint: typeof body.title === 'string' ? body.title : body.format }));
  if (field.kind === 'caseData') return caseDataItems(field.of, file, page);
  if (field.kind === 'columns') return columnItems(definitions, field.from);
  return metricNames(file, page).map((value) => ({ value, hint: '' }));
}

export interface Completion {
  ctx: CompletionContext;
  items: CompletionItem[];
}

/** What can be written in the value at the caret when it is a name of the file, or a word of its definitions or its actions. */
export function lookCompletion(text: string, at: number): Completion | undefined {
  const file = roughFile(text);
  const place = jsonPlace(text, at, file);
  if (!place) return undefined;
  const items = rank(itemsOf(place.field, file, file && pageAt(file, text, at)), place.prefix);
  if (items.length === 0) return undefined;
  const [, rest = '', close] = TAIL.exec(text.slice(at)) ?? [];
  return { items, ctx: { field: place.field.kind, prefix: place.prefix, start: at - place.prefix.length, end: at + rest.length, closed: close === '"' } };
}
