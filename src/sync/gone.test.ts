import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { checkDiagram } from 'oak-format/engine/read-diagram.js';
import { agreed, apartBy, change, lateBy, meet, people, sync } from '../test-utils/people.js';

const columns = [{ name: 'producto', type: 'text' }, { name: 'total', type: 'number' }];
const ventas: JsonObject = { columns, rows: [['pan', 3]] };
const chart: JsonObject = { id: 'c', kind: 'chart', chart: 'bar', data: { from: 'ventas', by: 'producto', sum: 'total' }, x: 0, y: 0, width: 200, height: 120 };
const flow = (more: JsonObject = {}): JsonObject => ({ type: 'flow', format: 3, nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ from: 'a', to: 'b' }], ...more });
const pulse: JsonObject = { durationMs: 500, frames: [{ at: 0 }, { at: 1, scale: 1.2 }] };
const body: JsonObject = { format: 'json', text: '{}' };

describe.each([
  ['apart', apartBy(meet)],
  ['on a copy that is behind', lateBy(meet)],
])('a definition that one takes out while another starts to use it: %s', (_name, merge) => {
  it.each<[string, JsonObject, JsonObject, JsonObject]>([
    ['a table that gets another name', { datasets: { ventas } }, { datasets: { otra: ventas } }, { shapes: [chart] }],
    ['a deleted table', { datasets: { ventas } }, {}, { shapes: [chart] }],
    ['a deleted animation', { motions: { pulso: pulse } }, {}, { nodes: [{ id: 'a', motion: 'pulso' }, { id: 'b' }] }],
    ['a deleted body', { bodies: { pedido: body } }, {}, { edges: [{ from: 'a', to: 'b', body: 'pedido' }] }],
  ])('%s is there again', (_what, defined, out, use) => {
    const merged = merge(flow(defined), flow(out), flow({ ...defined, ...use }));
    expect(() => checkDiagram(merged)).not.toThrow();
    for (const [kind, list] of Object.entries(defined)) expect(merged[kind]).toMatchObject(list as JsonObject);
    for (const [key, value] of Object.entries(use)) expect(merged[key]).toEqual(value);
  });

  it('puts it back in its page, and only there', () => {
    const file = (one: JsonObject, two: JsonObject = {}): JsonObject => ({
      type: 'pages',
      format: 3,
      pages: [one, two].map((more, i) => {
        const { format: _format, ...diagram } = flow(more);
        return { id: `p${i}`, name: `P${i}`, diagram };
      }),
    });
    const defined = { datasets: { ventas } };
    const merged = merge(file(defined, defined), file({}, {}), file({ ...defined, shapes: [chart] }, defined));
    expect(() => checkDiagram(merged)).not.toThrow();
    const [first, second] = merged.pages as { diagram: JsonObject }[];
    expect(first?.diagram.datasets).toEqual(defined.datasets);
    expect(second?.diagram.datasets).toBeUndefined();
  });

  it('stays out when nobody uses it', () => {
    const merged = merge(flow({ datasets: { ventas } }), flow(), flow({ datasets: { ventas }, title: 'Otro' }));
    expect(merged.datasets).toBeUndefined();
    expect(merged.title).toBe('Otro');
  });
});

it('shows its own author a use that is left without its table', () => {
  const start = flow({ datasets: { ventas }, shapes: [chart] });
  const wrong = flow({ shapes: [chart] });
  const [doc] = people(1, start);
  if (!doc) throw new Error('nobody');
  change(doc, start, wrong);
  expect(sync.readDoc(doc)).toEqual(wrong);
});

it('keeps what is then written in what was put back', () => {
  const start = flow({ datasets: { ventas } });
  const docs = people(2, start);
  docs.forEach((doc, i) => change(doc, start, i === 0 ? flow() : { ...start, shapes: [chart] }));
  meet(docs);
  const seen = agreed(docs);
  const next: JsonObject = { ...seen, datasets: { ventas: { columns, rows: [['pan', 9], ['té', 1]] } } };
  if (docs[0]) change(docs[0], seen, next);
  meet(docs);
  expect(agreed(docs)).toEqual(next);
});
