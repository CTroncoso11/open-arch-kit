import { describe, expect, it } from 'vitest';
import type { Json, JsonObject } from 'oak-format/engine/model/model.js';
import { apartBy, lateBy, meet, people, change, sync } from '../test-utils/people.js';

const ownValue = (object: Json | undefined, key: string): Json | undefined => {
  if (typeof object !== 'object' || object === null || Array.isArray(object)) return undefined;
  return Object.hasOwn(object, key) ? object[key] : undefined;
};

const tableOf = (doc: JsonObject): { columns: Json[]; rows: Json[][] } => {
  const dataset = ownValue(ownValue(doc, 'datasets'), 'v');
  const columns = ownValue(dataset, 'columns');
  const rows = ownValue(dataset, 'rows');
  return { columns: Array.isArray(columns) ? columns : [], rows: Array.isArray(rows) ? (rows as Json[][]) : [] };
};

it('keeps the keys named __proto__ in the shared document, alone and changed', () => {
  const text = (cells: string, position: string, field: string): JsonObject =>
    JSON.parse(
      `{"type":"flow","format":3,"datasets":{"__proto__":{"columns":[{"name":"id","type":"text"},{"name":"__proto__","type":"text"}],"rows":[["a","1"]]}},"positions":{"__proto__":${position}},"animate":{"steps":[{"actions":[{"do":"update","data":"__proto__","key":"a","cells":{"__proto__":${cells}}},{"do":"data","packet":"p","fields":{"__proto__":${field}}}]}]}}`,
    ) as JsonObject;
  const base = text('"2"', '{"x":1,"y":2}', '"uno"');
  const next = text('"3"', '{"x":4,"y":5}', '"dos"');
  const doc = sync.docFromJson(base);
  const read = sync.readDoc(doc);
  expect(JSON.stringify(read)).toBe(JSON.stringify(base));
  expect(ownValue(ownValue(read, 'datasets'), '__proto__')).toBeDefined();
  expect(ownValue(ownValue(read, 'positions'), '__proto__')).toEqual({ x: 1, y: 2 });
  change(doc, base, next);
  expect(JSON.stringify(sync.readDoc(doc))).toBe(JSON.stringify(next));
});

const BASE: JsonObject = {
  type: 'flow',
  format: 3,
  datasets: { v: { columns: [{ name: 'id', type: 'text' }, { name: 'n', type: 'text' }], rows: [['a', '1'], ['b', '2']] } },
};
const renamed = (): JsonObject => {
  const next = structuredClone(BASE);
  const columns = tableOf(next).columns;
  if (columns[1] && typeof columns[1] === 'object' && !Array.isArray(columns[1])) columns[1].name = 'total';
  return next;
};
const withCell = (value: string, row = 0): JsonObject => {
  const next = structuredClone(BASE);
  const rows = tableOf(next).rows;
  if (rows[row]) rows[row][1] = value;
  return next;
};

describe.each([
  ['at the same time', apartBy(meet)],
  ['on a copy that is behind', lateBy(meet)],
])('a renamed column and a cell of it, %s', (_name, join) => {
  it.each<[string, JsonObject, JsonObject]>([
    ['rename first', renamed(), withCell('9')],
    ['cell first', withCell('9'), renamed()],
  ])('keeps the cell with %s', (_order, first, second) => {
    const merged = join(BASE, first, second);
    expect(tableOf(merged).columns).toEqual([{ name: 'id', type: 'text' }, { name: 'total', type: 'text' }]);
    expect(tableOf(merged).rows).toEqual([['a', '9'], ['b', '2']]);
  });
});

it('keeps rows readable when a later edit changes the renamed cell again', () => {
  const merged = apartBy(meet)(BASE, renamed(), withCell('9'));
  const next = structuredClone(merged);
  tableOf(next).rows[0]![1] = '7';
  const [one, two] = people(2, merged);
  if (!one || !two) return;
  change(one, merged, next);
  expect(tableOf(sync.readDoc(one)).rows).toEqual([['a', '7'], ['b', '2']]);
  const back = structuredClone(next);
  tableOf(back).rows[0]![1] = '1';
  change(one, next, back);
  expect(tableOf(sync.readDoc(one)).rows).toEqual([['a', '1'], ['b', '2']]);
});
