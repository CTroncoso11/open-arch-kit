import { describe, expect, it } from 'vitest';
import type { Json, JsonObject } from 'oak-format/engine/model/model.js';
import { retargetRefs } from 'oak-format/engine/model/follow.js';
import { canRead } from 'oak-format/engine/read-diagram.js';
import { agreed, apartBy, change, lateBy, meet, people, sync } from '../test-utils/people.js';

const COLUMNS: Json[] = [
  { name: 'pais', type: 'text' },
  { name: 'total', type: 'number' },
  { name: 'ok', type: 'bool' },
];
const ROWS: Json[][] = [
  ['CL', 1, true],
  ['PE', 2, true],
  ['CO', 3, false],
];
const SCENARIO: JsonObject = { id: 'normal', title: 'Normal', expect: 'ok', steps: [{ actions: [{ do: 'show', on: ['a'] }] }, { actions: [{ do: 'hide', on: ['b'] }] }] };
const TAP: JsonObject = { on: 'a', actions: [{ do: 'show', on: ['b'] }] };
const BASE: JsonObject = {
  type: 'architecture',
  format: 3,
  zones: [{ id: 'z', title: 'Z', nodes: ['a', 'b', 'c'].map((id) => ({ id, label: id, tech: 'nodejs', endpoints: [{ id: 'crear', method: 'POST', path: '/x' }, { id: 'ver', method: 'GET', path: '/x' }] })) }],
  edges: [{ from: 'a', to: 'b' }],
  datasets: { ventas: { columns: COLUMNS, rows: ROWS } },
  bodies: { pedido: { format: 'json', text: '{"a":1}' } },
  scenarios: [SCENARIO, { ...SCENARIO, id: 'lento', title: 'Lento' }],
  taps: [TAP],
};

const table = (rows: Json[][], columns: Json[] = COLUMNS): JsonObject => ({ ...BASE, datasets: { ventas: { columns, rows } } });
const tableOf = (doc: JsonObject): { columns: Json[]; rows: Json[][] } => (doc.datasets as { ventas: { columns: Json[]; rows: Json[][] } }).ventas;
const cell = (row: number, column: number, value: Json): JsonObject => table(ROWS.map((cells, r) => (r === row ? cells.with(column, value) : cells)));
const put = (key: string, value: Json): JsonObject => ({ ...BASE, [key]: value });
const scenario = (more: JsonObject): JsonObject => ({ ...SCENARIO, ...more });
const [FIRST, SECOND] = BASE.scenarios as [JsonObject, JsonObject];

const withBoxes = (doc: JsonObject, change: (nodes: JsonObject[]) => JsonObject[]): JsonObject => ({ ...doc, zones: (doc.zones as JsonObject[]).map((zone) => ({ ...zone, nodes: change(zone.nodes as JsonObject[]) })) });
const renameBox = (doc: JsonObject, from: string, to: string): JsonObject => withBoxes(doc, (nodes) => nodes.map((node) => (node.id === from ? { ...node, id: to } : node)));
const withoutBox = (doc: JsonObject, id: string): JsonObject => withBoxes(doc, (nodes) => nodes.filter((node) => node.id !== id));

it('reads what was written, with any name of a column and of a table', () => {
  expect(canRead(BASE)).toBe(true);
  expect(sync.readDoc(sync.docFromJson(BASE))).toEqual(BASE);
  const names = ['__proto__', 'constructor', 'toString', 'type', 'id'];
  const odd = put('datasets', { constructor: { columns: names.map((name) => ({ name, type: 'text' })), rows: [names, ['', 'b', 'c', 'd', 'e']] } });
  const read = sync.readDoc(sync.docFromJson(odd));
  expect(read).toEqual(odd);
  const pages: JsonObject = { type: 'pages', pages: [{ id: 'p', title: 'P', diagram: BASE }] };
  expect(sync.readDoc(sync.docFromJson(pages))).toEqual(pages);
  expect(sync.toJson(sync.docFromJson(pages).getMap('doc'))).toEqual(pages);
});

it.each<[string, Json]>([
  ['a row with a cell less', { columns: COLUMNS, rows: [['CL', 1]] }],
  ['no columns', { columns: [], rows: [['CL']] }],
  ['two columns with one name', { columns: [COLUMNS[0] ?? null, COLUMNS[0] ?? null], rows: [['a', 'b']] }],
  ['two rows with one key', { columns: [COLUMNS[0] ?? null], rows: [['a'], ['a']] }],
  ['no key', { columns: [COLUMNS[0] ?? null], rows: [[null], [null]] }],
  ['rows that are not lists', { columns: COLUMNS, rows: [{ id: 'a' }, 3, null] }],
  ['rows that are a text', { columns: COLUMNS, rows: 'x' }],
])('its author reads a table with %s as it is', (_name, ventas) => {
  const wrong = put('datasets', { ventas });
  const [doc] = people(1, BASE);
  if (!doc) return;
  change(doc, BASE, wrong);
  expect(sync.readDoc(doc)).toEqual(wrong);
  change(doc, wrong, BASE);
  expect(sync.readDoc(doc)).toEqual(BASE);
});

describe.each([
  ['at the same time', apartBy(meet)],
  ['on a copy that is behind', lateBy(meet)],
])('people edit %s', (_name, join) => {
  const merge = (...versions: JsonObject[]): JsonObject => {
    const merged = join(BASE, ...versions);
    expect(canRead(merged)).toBe(true);
    return merged;
  };

  describe('a table', () => {
    it('keeps two cells of the same row', () => {
      expect(tableOf(merge(cell(1, 1, 20), cell(1, 2, false))).rows).toEqual([['CL', 1, true], ['PE', 20, false], ['CO', 3, false]]);
    });
    it('leaves one value, and no cell in another column, when both write the same cell', () => {
      const { rows } = tableOf(merge(cell(1, 1, 20), cell(1, 1, 30)));
      expect(rows.map((row) => row.length)).toEqual([3, 3, 3]);
      expect([20, 30]).toContain(rows[1]?.[1]);
      expect(rows[1]?.[2]).toBe(true);
    });
    it('keeps the rows that each one adds, and one of two with the same key', () => {
      const keys = (doc: JsonObject): Json[] => tableOf(doc).rows.map((row) => row[0] ?? null).sort();
      expect(keys(merge(table([...ROWS, ['MX', 4, true]]), table([['AR', 5, true], ...ROWS])))).toEqual(['AR', 'CL', 'CO', 'MX', 'PE']);
      expect(keys(merge(table([...ROWS, ['MX', 4, true]]), table([...ROWS, ['MX', 5, true]])))).toEqual(['CL', 'CO', 'MX', 'PE']);
    });
    it('gives each cell to its column when one adds a column in the middle and the other writes cells and rows', () => {
      const wide = table(ROWS.map((row) => row.toSpliced(1, 0, 'x')), COLUMNS.toSpliced(1, 0, { name: 'moneda', type: 'text' }));
      const merged = tableOf(merge(wide, table([...ROWS.map((row) => row.with(1, 9)), ['MX', 4, true]])));
      expect(merged.rows).toEqual([['CL', 'x', 9, true], ['PE', 'x', 9, true], ['CO', 'x', 9, false], ['MX', null, 4, true]]);
    });
    it('gives each cell to its column when one takes a column away', () => {
      const merged = tableOf(merge(table(ROWS.map((row) => row.toSpliced(1, 1)), COLUMNS.toSpliced(1, 1)), table([...ROWS.map((row) => row.with(2, null)), ['MX', 4, true]])));
      expect(merged.rows).toEqual([['CL', null], ['PE', null], ['CO', null], ['MX', true]]);
    });
    it('has one column when both add the same one', () => {
      const wide = (value: Json): JsonObject => table(ROWS.map((row) => [...row, value]), [...COLUMNS, { name: 'nota', type: 'text' }]);
      const merged = tableOf(merge(wide('uno'), wide('dos')));
      expect(merged.columns).toHaveLength(4);
      expect(new Set(merged.rows.map((row) => row.length))).toEqual(new Set([4]));
    });
    it('a deleted row stays deleted, and the rest keeps what was written', () => {
      expect(tableOf(merge(table(ROWS.slice(1)), cell(2, 1, 30))).rows).toEqual([['PE', 2, true], ['CO', 30, false]]);
      expect(tableOf(merge(table(ROWS.slice(1)), cell(0, 1, 30))).rows).toEqual([['PE', 2, true], ['CO', 3, false]]);
    });
    it('carries a new order over, and what the other wrote in a row that did not move', () => {
      const [cl = [], pe = [], co = []] = ROWS;
      expect(tableOf(merge(table([co, cl, pe]))).rows).toEqual([co, cl, pe]);
      expect(tableOf(merge(table([co, cl, pe]), cell(1, 1, 20))).rows).toEqual([co, cl, ['PE', 20, true]]);
    });
    it('keeps two tables made at once in a file that had none', () => {
      const { datasets: _none, ...bare } = BASE;
      const merged = join(bare, { ...bare, datasets: { uno: { columns: COLUMNS, rows: ROWS } } }, { ...bare, datasets: { dos: { columns: COLUMNS, rows: ROWS } } });
      expect(merged.datasets).toEqual({ uno: { columns: COLUMNS, rows: ROWS }, dos: { columns: COLUMNS, rows: ROWS } });
    });
  });

  describe('the ways it plays', () => {
    const steps = SCENARIO.steps as JsonObject[];
    it('keeps the title that one writes and the step that the other adds', () => {
      const added = [...steps, { actions: [{ do: 'show', on: ['c'] }] }];
      expect(merge(put('scenarios', [scenario({ title: 'Otro' }), SECOND]), put('scenarios', [scenario({ steps: added }), SECOND])).scenarios).toEqual([scenario({ title: 'Otro', steps: added }), SECOND]);
    });
    it('keeps what one changes in an action that the other moves to another step', () => {
      const moved = [{ actions: [] }, { actions: [{ do: 'hide', on: ['b'] }, { do: 'show', on: ['a'] }] }];
      const changed = [{ actions: [{ do: 'show', on: ['a'], overMs: 900 }] }, steps[1] ?? {}];
      const merged = merge(put('scenarios', [scenario({ steps: changed }), SECOND]), put('scenarios', [scenario({ steps: moved }), SECOND]));
      expect(JSON.stringify(merged.scenarios).match(/"overMs":900/g)).toHaveLength(1);
    });
    it('keeps the scenario that each one adds, also with the same id', () => {
      const added = (id: string, title: string): JsonObject => put('scenarios', [FIRST, SECOND, scenario({ id, title })]);
      const ids = (doc: JsonObject): Json[] => (doc.scenarios as JsonObject[]).map(({ id }) => id ?? null).sort();
      expect(ids(merge(added('uno', '1'), added('dos', '2')))).toEqual(['dos', 'lento', 'normal', 'uno']);
      const same = ids(merge(added('uno', '1'), added('uno', '2')));
      expect(new Set(same).size).toBe(same.length);
      expect(same).toEqual(expect.arrayContaining(['lento', 'normal', 'uno']));
    });
    it('carries a new order of scenarios over, and both who move the same one leave one', () => {
      const swapped = put('scenarios', [SECOND, FIRST]);
      expect(merge(swapped).scenarios).toEqual([SECOND, FIRST]);
      expect(merge(swapped, swapped).scenarios).toHaveLength(2);
    });
    describe('and the data of a case', () => {
      const value = (to: Json): JsonObject => ({ do: 'value', data: 'stock', to });
      const CASE = scenario({ data: { stock: 3 }, seen: { stock: { on: 'b' } }, steps: [...steps, { actions: [value(2)] }] });
      const START = put('scenarios', [CASE, SECOND]);
      const both = (...versions: JsonObject[]): JsonObject => {
        const merged = join(START, ...versions);
        expect(canRead(merged)).toBe(true);
        return merged;
      };
      const case1 = (more: JsonObject): JsonObject => put('scenarios', [{ ...CASE, ...more }, SECOND]);
      const now = (doc: JsonObject): JsonObject => (doc.scenarios as JsonObject[])[0] ?? {};

      it('carries them', () => expect(sync.readDoc(sync.docFromJson(START))).toEqual(START));
      it('keeps the one that each person adds, and its place', () => {
        const added = (name: string, place: JsonObject): JsonObject => case1({ data: { stock: 3, [name]: 1 }, seen: { stock: { on: 'b' }, [name]: place } });
        expect(now(both(added('uno', { on: 'a' }), added('dos', { travels: true })))).toMatchObject({ data: { stock: 3, uno: 1, dos: 1 }, seen: { stock: { on: 'b' }, uno: { on: 'a' }, dos: { travels: true } } });
      });
      it('keeps the first ones of two people', () => {
        const first = (name: string): JsonObject => put('scenarios', [FIRST, { ...SECOND, data: { [name]: 1 }, seen: { [name]: { on: 'a' } } }]);
        const merged = merge(first('uno'), first('dos')).scenarios as JsonObject[];
        expect(merged[1]).toMatchObject({ data: { uno: 1, dos: 1 }, seen: { uno: { on: 'a' }, dos: { on: 'a' } } });
      });
      it('keeps the one that is added while another person takes out all of them', () => {
        const { data: _data, seen: _seen, ...bare }: JsonObject = { ...CASE, steps };
        expect(now(both(put('scenarios', [bare, SECOND]), case1({ data: { stock: 3, otro: 1 }, seen: { stock: { on: 'b' }, otro: { on: 'a' } } })))).toMatchObject({ data: { otro: 1 }, seen: { otro: { on: 'a' } }, steps });
      });
      it('leaves a datum in one place when two people move it', () => {
        const { seen } = now(both(case1({ seen: { stock: { travels: true } } }), case1({ seen: { stock: { on: 'a' } } })));
        expect([{ stock: { travels: true } }, { stock: { on: 'a' } }]).toContainEqual(seen);
      });
      it('follows a box that another person renames or takes out', () => {
        const renamed = both(retargetRefs(renameBox(START, 'c', 'caja'), 'c', 'caja'), case1({ seen: { stock: { on: 'c' } } }));
        expect(now(renamed).seen ?? { stock: { on: 'caja' } }).toEqual({ stock: { on: 'caja' } });
        const moved = both(retargetRefs(renameBox(START, 'b', 'base'), 'b', 'base'), case1({ data: { stock: 5 } }));
        expect(now(moved)).toMatchObject({ data: { stock: 5 }, seen: { stock: { on: 'base' } } });
        expect(now(both(withoutBox(START, 'c'), case1({ seen: { stock: { on: 'c' } } })))).not.toHaveProperty('seen');
      });
      it('takes out the place and the changes that one gives to a datum that the other takes out', () => {
        const { data: _data, seen: _seen, ...bare }: JsonObject = { ...CASE, steps };
        const merged = now(both(put('scenarios', [bare, SECOND]), case1({ seen: { stock: { on: 'a' } }, steps: [...steps, { actions: [value(2)] }, { actions: [value(1)] }] })));
        expect(merged).toEqual(bare);
      });
    });
    it('a deleted scenario stays deleted and leaves nothing of what the other put in it', () => {
      const merged = merge(put('scenarios', [SECOND]), put('scenarios', [scenario({ steps: [{ actions: [{ do: 'hide', on: ['b'] }, { do: 'show', on: ['a'] }] }] }), SECOND]));
      expect(merged.scenarios).toEqual([SECOND]);
    });
    it('joins the actions that two people give to one piece', () => {
      const tap = (on: string, action: JsonObject): JsonObject => put('taps', [TAP, { on, actions: [action] }]);
      const merged = merge(tap('c', { do: 'hide', on: ['a'] }), tap('c', { do: 'hide', on: ['b'] })).taps as JsonObject[];
      expect(merged.map(({ on }) => on)).toEqual(['a', 'c']);
      expect(merged[1]?.actions).toHaveLength(2);
    });
    it('a deleted touch does not leave its actions loose in the list', () => {
      const { taps: _none, ...bare } = BASE;
      const both = put('taps', [{ on: 'a', actions: [{ do: 'show', on: ['b'], then: [{ do: 'hide', on: ['a'] }] }] }]);
      expect(join(BASE, bare, both).taps).toBeUndefined();
    });
  });

  it('keeps the changes of two bodies, and of the name and the text of one', () => {
    const { pedido } = BASE.bodies as Record<string, JsonObject>;
    const merged = merge(put('bodies', { pedido: { ...pedido, title: 'Pedido' } }), put('bodies', { pedido: { ...pedido, text: '{"a":2}' }, otro: { format: 'text', text: 'x' } }));
    expect(merged.bodies).toEqual({ pedido: { format: 'json', title: 'Pedido', text: '{"a":2}' }, otro: { format: 'text', text: 'x' } });
  });

  it('carries a new order of endpoints over', () => {
    const doc = structuredClone(BASE);
    const node = ((doc.zones as JsonObject[])[0]?.nodes as JsonObject[])[0] ?? {};
    node.endpoints = [...(node.endpoints as Json[])].reverse();
    expect(merge(doc)).toEqual(doc);
  });
});

it('a change after a merge finds what its author saw', () => {
  const docs = people(2, BASE);
  const [one, two] = docs;
  if (!one || !two) return;
  change(one, BASE, table([...ROWS, ['MX', 4, true]]));
  change(two, BASE, table([...ROWS, ['MX', 5, true]]));
  meet(docs);
  const seen = agreed(docs);
  change(one, seen, BASE);
  meet(docs);
  expect(tableOf(agreed(docs)).rows).toEqual(ROWS);
});

describe.each([
  ['at the same time', apartBy(meet)],
  ['on a copy that is behind', lateBy(meet)],
])('right changes that are wrong together, %s', (_name, join) => {
  const right = (start: JsonObject, ...versions: JsonObject[]): JsonObject => {
    for (const version of [start, ...versions]) expect(canRead(version)).toBe(true);
    const merged = join(start, ...versions);
    expect(canRead(merged)).toBe(true);
    return merged;
  };
  const link = (from: string, to: string): JsonObject => ({ from, to, value: 1 });
  const SANKEY: JsonObject = { type: 'sankey', format: 3, nodes: [{ id: 'a' }], links: [link('a', 'b')], datasets: { d: { columns: [{ name: 'k', type: 'text' }, { name: 'z', type: 'text' }], rows: [['1', 'x']] } } };
  const TOPIC: JsonObject = { type: 'topic', format: 3, id: 't', partitions: 3, events: [{ label: 'uno', partition: 0 }], groups: [{ id: 'g' }] };

  it('a column of numbers and a cell with a text', () => {
    const set = (type: string, cells: Json[]): JsonObject => ({ ...BASE, datasets: { ventas: { columns: [{ name: 'id', type: 'number' }, { name: 'n', type }], rows: cells.map((value, i) => [i, value]) } } });
    const merged = right(set('text', ['1', '2']), set('number', [1, 2]), set('text', ['1', 'dos']));
    expect(tableOf(merged).columns[1]).toEqual({ name: 'n', type: 'text' });
    expect(tableOf(merged).rows).toEqual([[0, '1'], [1, 'dos']]);
  });

  it('two links that close a loop, and two nodes with one id', () => {
    const { links } = right(SANKEY, { ...SANKEY, links: [link('a', 'b'), link('b', 'c')] }, { ...SANKEY, links: [link('a', 'b'), link('c', 'a')] });
    expect(links).toHaveLength(2);
    const nodes = right(SANKEY, { ...SANKEY, nodes: [{ id: 'a' }, { id: 'n', title: 'Uno' }] }, { ...SANKEY, nodes: [{ id: 'a' }, { id: 'n', title: 'Dos' }] });
    expect(new Set((nodes.nodes as JsonObject[]).map(({ id }) => id)).size).toBe((nodes.nodes as JsonObject[]).length);
  });

  it('a Sankey that reads a table and has a new link', () => {
    const { links: _links, ...bare } = SANKEY;
    const merged = right(SANKEY, { ...bare, data: { from: 'd', by: 'k', split: 'z' } }, { ...SANKEY, links: [link('a', 'b'), link('b', 'c')] });
    expect(merged.data === undefined || merged.links === undefined || (merged.links as Json[]).length === 0).toBe(true);
  });

  it('a topic with less partitions, and an event and a group in the one that went away', () => {
    right(TOPIC, { ...TOPIC, partitions: 1 }, { ...TOPIC, events: [{ label: 'uno', partition: 0 }, { label: 'dos', partition: 2 }], groups: [{ id: 'g', committed: [1, 0, 1] }] });
    right(TOPIC, { ...TOPIC, groups: [{ id: 'g' }, { id: 'h', title: 'Uno' }] }, { ...TOPIC, groups: [{ id: 'g' }, { id: 'h', title: 'Dos' }] });
    const at = (offset: number): JsonObject => ({ ...TOPIC, events: [{ label: 'uno', partition: 0 }, { label: `e${offset}`, partition: 0, offset }] });
    right(TOPIC, at(9), at(4));
  });

  it('two rows of a box, and two charts, with one id', () => {
    const box = (...rows: JsonObject[]): JsonObject => ({ type: 'architecture', format: 3, nodes: [{ id: 'api', title: 'API', endpoints: rows }], zones: [], edges: [] });
    const row = (id: string, path: string): JsonObject => ({ id, method: 'GET', path });
    right(box(row('a', '/a')), box(row('a', '/a'), row('b', '/b')), box(row('a', '/a'), row('b', '/c')));
    const drawn = (...shapes: JsonObject[]): JsonObject => ({ ...box(row('a', '/a')), shapes });
    const shape = (id: string, x: number): JsonObject => ({ id, kind: 'rect', x, y: 0, width: 9, height: 9 });
    const merged = right(drawn(), drawn(shape('rect', 0)), drawn(shape('rect', 40)));
    expect(new Set((merged.shapes as JsonObject[]).map(({ id }) => id)).size).toBe((merged.shapes as JsonObject[]).length);
  });
});

it('a change of a topic after a merge finds what its author saw', () => {
  const start: JsonObject = { type: 'topic', format: 3, id: 't', partitions: 3, events: [{ label: 'uno', partition: 2 }] };
  const docs = people(2, start);
  const [one, two] = docs;
  if (!one || !two) return;
  change(one, start, { ...start, partitions: 1, events: [{ label: 'uno' }] });
  change(two, start, { ...start, events: [{ label: 'uno', partition: 2 }, { label: 'dos', partition: 2 }] });
  meet(docs);
  const seen = agreed(docs);
  expect(canRead(seen)).toBe(true);
  const next = { ...seen, events: [...(seen.events as Json[]), { label: 'tres' }] };
  change(one, seen, next);
  meet(docs);
  expect(agreed(docs)).toEqual(next);
});
