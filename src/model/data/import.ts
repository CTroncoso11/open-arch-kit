import { BodyError, lineIndex } from 'oak-format/engine/model/data/body/node.js';
import { parseJson } from 'oak-format/engine/model/data/body/json.js';
import type { BodyNode, Parsed } from 'oak-format/engine/model/data/body/types.js';
import { parseXml, XML_TEXT } from 'oak-format/engine/model/data/body/xml.js';
import { readDelimited } from 'oak-format/engine/model/data/delimited.js';
import { DATA_LIMITS } from 'oak-format/engine/model/data/types.js';
import type { Cell, ColumnType, Dataset } from 'oak-format/engine/model/data/types.js';
import { inferDataset } from './infer.js';
import type { RawColumn } from './infer.js';

export type TableProblem = 'empty' | 'json' | 'csv' | 'xml' | 'tooMany' | 'noRows';
export type TableResult = { dataset: Dataset } | { problem: TableProblem; detail?: string };

type Row = ReadonlyMap<string, Cell>;
/** How a table is read: its title, and the types that some columns already have. */
interface Reading {
  title: string | undefined;
  typeOf: ((column: string) => ColumnType | undefined) | undefined;
}

const INTEGER = /^-?\d+$/;

function finish(names: readonly string[], rows: readonly (readonly (Cell | undefined)[])[], reading: Reading): TableResult {
  if (names.length === 0 || rows.length === 0) return { problem: 'noRows' };
  if (names.length > DATA_LIMITS.columns) return { problem: 'tooMany', detail: `columns: ${names.length}` };
  if (rows.length > DATA_LIMITS.rows) return { problem: 'tooMany', detail: `rows: ${rows.length}` };
  const columns: RawColumn[] = names.map((name, at) => ({ name, values: rows.map((row) => row[at] ?? null) }));
  return { dataset: inferDataset(columns, reading.title, reading.typeOf) };
}

/** Rows by name: the columns are all the names, in order of appearance. */
function fromRecords(records: readonly Row[], reading: Reading, nameOf: (key: string) => string = (key) => key): TableResult {
  const keys = [...new Set(records.flatMap((record) => [...record.keys()]))];
  return finish(
    keys.map(nameOf),
    records.map((record) => keys.map((key) => record.get(key))),
    reading,
  );
}

/** The value as `JSON.parse` would give it, except an integer too long for a number, which keeps its digits. */
function jsonCell(node: BodyNode): Cell {
  const value = node.value ?? '';
  if (node.kind === 'text') return value;
  if (node.kind === 'bool') return value === 'true';
  if (node.kind === 'null') return null;
  if (node.kind !== 'number') return jsonText(node);
  const number = Number(value);
  return Number.isFinite(number) && (!INTEGER.test(value) || Number.isSafeInteger(number)) ? number : value;
}

/** A value inside a cell, written back as JSON. */
function jsonText(node: BodyNode): string {
  const children = node.children ?? [];
  if (node.kind === 'list') return `[${children.map(jsonText).join(',')}]`;
  if (node.kind === 'object') return `{${children.map((child) => `${JSON.stringify(child.key)}:${jsonText(child)}`).join(',')}}`;
  if (node.kind === 'text') return JSON.stringify(node.value ?? '');
  return node.value ?? 'null';
}

function listsIn(node: BodyNode, depth: number): BodyNode[] {
  return (node.children ?? []).flatMap((child) => {
    if (child.kind === 'list') return [child];
    return child.kind === 'object' && depth > 0 ? listsIn(child, depth - 1) : [];
  });
}

const recordOf = (node: BodyNode, cell: (child: BodyNode) => Cell): Row =>
  new Map((node.children ?? []).map((child) => [child.key ?? '', cell(child)]));

function fromArrays(rows: BodyNode[], reading: Reading): TableResult {
  const cells = rows.map((row) => row.children ?? []);
  const first = cells[0] ?? [];
  const header = first.length > 0 && first.every((node) => node.kind === 'text');
  const data = header ? cells.slice(1) : cells;
  const width = header ? first.length : data.reduce((most, row) => Math.max(most, row.length), 0);
  const long = data.findIndex((row) => row.length > width);
  if (long >= 0) return { problem: 'json', detail: `row ${long + 1}: ${data[long]?.length} > ${width}` };
  const names = header ? first.map((node) => node.value ?? '') : Array.from({ length: width }, (_, index) => `column${index + 1}`);
  return finish(
    names,
    data.map((row) => row.map(jsonCell)),
    reading,
  );
}

function fromJson(tree: BodyNode, reading: Reading): TableResult {
  const lists = tree.kind === 'list' ? [tree] : listsIn(tree, 4);
  const [list] = lists;
  if (!list || lists.length > 1) return { problem: 'json', detail: `arrays: ${lists.length}` };
  const rows = list.children ?? [];
  if (rows.every((row) => row.kind === 'object')) return fromRecords(rows.map((row) => recordOf(row, jsonCell)), reading);
  if (rows.every((row) => row.kind === 'list')) return fromArrays(rows, reading);
  return { problem: 'json' };
}

/** The first list of elements with something inside: those are the rows. */
function repeated(node: BodyNode): BodyNode[] | undefined {
  const children = node.children ?? [];
  if (node.kind === 'list' && children.some((child) => child.kind === 'object')) return children;
  for (const child of children) {
    const found = repeated(child);
    if (found) return found;
  }
  return undefined;
}

/** Without such a list: a list of plain values, or one record inside its wrappers. */
function single(root: BodyNode): BodyNode[] {
  if (root.kind === 'list') return root.children ?? [];
  let node = root;
  for (let [only] = node.children ?? []; node.children?.length === 1 && only?.kind === 'object'; [only] = node.children ?? []) node = only;
  return node.kind === 'object' ? [node] : [];
}

const xmlCell = (node: BodyNode): Cell => (node.children ? jsonText(node) : (node.value ?? null));

function xmlRecord(node: BodyNode): Row {
  if (node.kind === 'object') return recordOf(node, xmlCell);
  return new Map(node.value ? [[XML_TEXT, xmlCell(node)]] : []);
}

const xmlName = (key: string): string => (key === XML_TEXT ? 'value' : key.replace(/^@/, ''));

function fromXml(tree: BodyNode, reading: Reading): TableResult {
  return fromRecords((repeated(tree) ?? single(tree)).map(xmlRecord), reading, xmlName);
}

function fromTree(
  text: string,
  problem: 'json' | 'xml',
  parse: (text: string) => Parsed,
  read: (tree: BodyNode, reading: Reading) => TableResult,
  reading: Reading,
): TableResult {
  try {
    return read(parse(text).tree, reading);
  } catch (error) {
    if (!(error instanceof BodyError)) throw error;
    return { problem, ...(error.offset === undefined ? {} : { detail: `line ${lineIndex(text)(error.offset)}` }) };
  }
}

function fromCsv(text: string, reading: Reading): TableResult {
  const parsed = readDelimited(text);
  if ('unclosed' in parsed) return { problem: 'csv', detail: `line ${parsed.unclosed.line}` };
  const loose = parsed.rows.find((row) => row.loose !== undefined);
  if (loose) return { problem: 'csv', detail: `line ${loose.loose}` };
  const [header, ...data] = parsed.rows.filter((row) => row.cells.some((cell) => cell.value.trim() !== ''));
  if (!header) return { problem: 'noRows' };
  const width = header.cells.length;
  const long = data.find((row) => row.cells.slice(width).some((cell) => cell.value.trim() !== ''));
  if (long) return { problem: 'csv', detail: `line ${long.line}: ${long.cells.length} > ${width}` };
  return finish(
    header.cells.map((cell) => cell.value.replace(/\r\n?/g, '\n')),
    data.map((row) => row.cells.map((cell) => cell.value.replace(/\r\n?/g, '\n'))),
    reading,
  );
}

export function readTable(text: string, name?: string, typeOf?: Reading['typeOf']): TableResult {
  const input = text.startsWith('\uFEFF') ? text.slice(1) : text;
  const trimmed = input.trim();
  if (trimmed === '') return { problem: 'empty' };
  const reading: Reading = { title: name?.trim() || undefined, typeOf };
  if (trimmed[0] === '[' || trimmed[0] === '{') return fromTree(trimmed, 'json', parseJson, fromJson, reading);
  if (trimmed[0] === '<') return fromTree(trimmed, 'xml', parseXml, fromXml, reading);
  return fromCsv(input, reading);
}
