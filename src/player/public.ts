import { contentTypeOf } from 'oak-format/engine/model/data/body/content.js';
import { cellKey } from 'oak-format/engine/model/data/rows.js';
import { isCell } from 'oak-format/engine/model/data/cells.js';
import { HIDDEN, isPrivateName } from 'oak-format/engine/model/data/private.js';
import { hasColumnSteps, tableUses, type NameUse } from 'oak-format/engine/model/data/uses.js';
import { definitionsIn } from 'oak-format/engine/model/look/definitions.js';
import { isObject, type Json, type JsonObject } from 'oak-format/engine/model/model.js';
import { TABLE } from 'oak-format/engine/size/arch-content.js';

/* The diagram that travels inside a page that plays it. Whoever opens the page can read all of it, so what is private stays out. */

/** Each private value by another one that says nothing; equal ones stay equal, so a change of a value is still a change. */
class Masks {
  private readonly known = new Map<string, string>();
  of(value: Json): Json {
    if (value === null) return value;
    const key = isCell(value) ? cellKey(value) : JSON.stringify(value);
    const mask = this.known.get(key) ?? `${HIDDEN}${this.known.size || ''}`;
    this.known.set(key, mask);
    return mask;
  }
}

const mapObject = (value: JsonObject, change: (entry: Json, name: string) => Json): JsonObject => Object.fromEntries(Object.entries(value).map(([name, entry]) => [name, change(entry, name)]));
const inside = (value: Json | undefined, name: string): Json | undefined => (isObject(value) && Object.hasOwn(value, name) ? value[name] : undefined);

/** The names of a list of columns or fields, each one in its place. */
const namesIn = (list: Json | undefined): string[] => (Array.isArray(list) ? list.map((item) => (isObject(item) && typeof item.name === 'string' ? item.name : '')) : []);

/** Every object of the document, with what is in it already changed. */
function everyObject(value: Json, change: (found: JsonObject) => JsonObject): Json {
  if (Array.isArray(value)) return value.map((item) => everyObject(item, change));
  return isObject(value) ? change(mapObject(value, (entry) => everyObject(entry, change))) : value;
}

/** The names of the private fields of each packet. */
function privateFields(packets: Json | undefined): Map<string, Set<string>> {
  if (!isObject(packets)) return new Map();
  return new Map(
    Object.entries(packets).map(([id, packet]) => {
      const fields = inside(packet, 'fields');
      return [id, new Set((Array.isArray(fields) ? fields : []).flatMap((field) => (isObject(field) && field.private === true && typeof field.name === 'string' ? [field.name] : [])))];
    }),
  );
}

const QUERY_COLUMNS = ['by', 'sum', 'avg', 'split', 'x', 'y', 'color', 'size'] as const;
const HEAT_COLUMNS = ['metric', 'on', 'time'] as const;
const texts = (values: readonly (Json | undefined)[]): string[] => values.filter((value) => typeof value === 'string');

/** The columns of `set` that this table, chart or heat map reads. */
function columnsRead({ owner, key, chart }: NameUse, set: readonly string[]): string[] {
  if (key === 'table') return Array.isArray(owner.show) ? texts(owner.show) : set.slice(0, TABLE.usualColumns);
  if (key === 'from') return [...texts(QUERY_COLUMNS.map((name) => owner[name])), ...(Array.isArray(owner.steps) && hasColumnSteps({ owner, ...(chart === undefined ? {} : { chart }) }) ? texts(owner.steps) : [])];
  return texts(HEAT_COLUMNS.map((name) => owner[name]));
}

/** The columns with a private name that nothing in the drawing reads. */
function hiddenColumns(diagram: JsonObject): Map<string, string[]> {
  const { datasets } = diagram;
  if (!isObject(datasets)) return new Map();
  const uses = tableUses(diagram).filter(({ path }) => path.length > 0);
  return new Map(
    Object.entries(datasets).map(([id, set]) => {
      const columns = namesIn(inside(set, 'columns'));
      const read = new Set(uses.filter(({ owner, key }) => owner[key] === id).flatMap((use) => columnsRead(use, columns)));
      return [id, columns.filter((name) => isPrivateName(name) && !read.has(name))];
    }),
  );
}

/** The headers of a packet say the type of its body, and nothing else of it goes in the page. */
function typesOnly(bodies: Json | undefined, packets: Json | undefined): JsonObject {
  if (!isObject(bodies) || !isObject(packets)) return {};
  const used = new Set(Object.values(packets).flatMap((packet) => (isObject(packet) && packet.headers === true ? [packet.body] : [])));
  const kept = Object.entries(definitionsIn({ bodies }).bodies ?? {}).flatMap(([name, body]): [string, Json][] => (used.has(name) ? [[name, { format: 'text', type: contentTypeOf(body), text: '' }]] : []));
  return kept.length > 0 ? { bodies: Object.fromEntries(kept) } : {};
}

/** What a page needs of `diagram` to play it: without the bodies, and with nothing in place of each private value that its drawing does not show. */
export function publicDiagram(diagram: JsonObject): JsonObject {
  const { bodies, datasets, ...rest } = diagram;
  const masks = new Masks();
  const fields = privateFields(rest.packets);
  const columns = hiddenColumns(diagram);
  const namesOf = new Map(isObject(datasets) ? Object.entries(datasets).map(([id, set]) => [id, namesIn(inside(set, 'columns'))]) : []);
  const isHiddenAt = (data: string, at: number): boolean => {
    const name = namesOf.get(data)?.[at];
    return name !== undefined && columns.get(data)?.includes(name) === true;
  };
  const maskCells = (row: Json | undefined, data: string): Json | undefined => (Array.isArray(row) ? row.map((cell, at) => (isHiddenAt(data, at) ? masks.of(cell) : cell)) : row);
  const maskNames = (cells: Json | undefined, isHidden: (name: string) => boolean): Json | undefined => (isObject(cells) ? mapObject(cells, (cell, name) => (isHidden(name) ? masks.of(cell) : cell)) : cells);
  const put = (found: JsonObject, name: string, value: Json | undefined): JsonObject => (value === undefined ? found : { ...found, [name]: value });

  const action = (found: JsonObject): JsonObject => {
    const { do: kind, packet, data } = found;
    if (kind === 'data' && typeof packet === 'string') return put(found, 'fields', maskNames(found.fields, (name) => isPrivateName(name) || fields.get(packet)?.has(name) === true));
    if (typeof data !== 'string') return found;
    if (kind === 'value') return found.to === undefined ? found : { ...found, to: maskDatum(data, found.to) };
    const isHidden = (name: string): boolean => columns.get(data)?.includes(name) === true;
    if (kind === 'insert') return put(found, 'row', maskCells(found.row, data));
    const keyed = found.key !== undefined && isHiddenAt(data, 0) ? { ...found, key: masks.of(found.key) } : found;
    if (kind === 'update') return put(keyed, 'cells', maskNames(found.cells, isHidden));
    if (kind === 'delete') return keyed;
    return kind === 'select' ? put(found, 'where', maskNames(found.where, isHidden)) : found;
  };
  const packet = (found: Json): Json => {
    if (!isObject(found)) return found;
    const { body, ...rest } = found;
    const own = found.headers === true && body !== undefined ? { ...rest, body } : rest;
    if (!Array.isArray(own.fields)) return own;
    return { ...own, fields: own.fields.map((field) => (isObject(field) && typeof field.name === 'string' && field.value !== undefined && (field.private === true || isPrivateName(field.name)) ? { ...field, value: masks.of(field.value) } : field)) };
  };
  const ofDatum = new Map<string, Masks>();
  /** Each private datum has its own masks, the same ones in the cases, the steps and the taps. */
  const maskDatum = (name: string, value: Json): Json => {
    if (!isPrivateName(name)) return value;
    const own = ofDatum.get(name) ?? new Masks();
    ofDatum.set(name, own);
    return own.of(value);
  };
  const withData = (played: Json): Json => (isObject(played) && isObject(played.data) ? { ...played, data: mapObject(played.data, (cell, name) => maskDatum(name, cell)) } : played);

  /** A mask is a text, so the column is one too: a change of a number would not fit in it. */
  const dataset = (set: Json, id: string): Json => {
    if (!isObject(set)) return set;
    const { columns: own, rows } = set;
    return {
      ...set,
      ...(Array.isArray(own) ? { columns: own.map((column, at) => (isObject(column) && isHiddenAt(id, at) ? { ...column, type: 'text' } : column)) } : {}),
      ...(Array.isArray(rows) ? { rows: rows.map((row) => maskCells(row, id) ?? row) } : {}),
    };
  };

  // What the cases start with takes the first masks. An animation has data when it is a case that is exported.
  const started: JsonObject = {
    ...rest,
    ...(Array.isArray(rest.scenarios) ? { scenarios: rest.scenarios.map(withData) } : {}),
    ...(rest.animate === undefined ? {} : { animate: withData(rest.animate) }),
  };
  const acted = everyObject(started, action);
  if (!isObject(acted)) return rest;
  return {
    ...acted,
    ...(isObject(acted.packets) ? { packets: mapObject(acted.packets, packet) } : {}),
    ...typesOnly(bodies, rest.packets),
    ...(isObject(datasets) ? { datasets: mapObject(datasets, dataset) } : {}),
  };
}
