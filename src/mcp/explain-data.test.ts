import { describe, expect, it } from 'vitest';
import { toOak } from 'oak-format/engine/dsl/index.js';
import { loadDoc } from '../doc-text.js';
import { toJson } from '../json-value.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import type { JsonObject } from '../model/index.js';
import { SHOP, shopPages } from '../test-utils/shop.js';
import { explainRef } from './explain-ref.js';
import type { Data } from './result.js';

const TEXT = toOak(SHOP);
function explain(ref: string, page?: string, text = TEXT): Promise<Data> {
  const doc = loadDoc(text, 'compra.oak');
  return explainRef({ doc, data: toJson(doc.data) }, page, ref);
}

describe('explain_element of a file with data', () => {
  it('tells the scenarios and the taps besides the animation, with their times and lines', async () => {
    const told = await explain('animate');
    expect(told).toMatchObject({ kind: 'animation', preset: 'scene', steps: [{ index: 0 }], scenarios: [{ id: 'normal' }, { id: 'caido' }], taps: [{ on: 'app' }, { on: 'api.ver', totalMs: 400 }] });
    expect(told.scenarios).toMatchObject([{ title: 'Normal', totalMs: 1800, expect: 201, isAsExpected: false, line: expect.any(Number) as number }, {}]);
    expect(JSON.stringify(told.scenarios)).toContain('{"actionPath":[1],"do":"set","on":"api","look":{},"metrics":{"cpu":90},"fromMs":0,"toMs":250');
  });

  it('tells the data of a scenario, where each one is seen and when it changes', async () => {
    const [normal, ...others] = objects(SHOP.scenarios);
    const doc: JsonObject = { ...SHOP, scenarios: [{ ...normal, data: { stock: 3, total: 9, pago: 'visa' }, seen: { stock: { on: 'db' }, total: { travels: true } }, steps: [{ actions: [{ do: 'value', data: 'stock', to: 2 }] }] }, ...others] };
    const { scenarios } = await explain('animate', undefined, toOak(doc));
    expect(scenarios).toMatchObject([
      {
        id: 'normal',
        totalMs: 400,
        data: [{ name: 'stock', value: 3, on: 'db' }, { name: 'total', value: 9, travels: true }, { name: 'pago', value: 'visa' }],
        steps: [{ actions: [{ actionPath: [0], do: 'value', data: 'stock', to: 2, fromMs: 0, toMs: 400, line: expect.any(Number) as number }] }],
      },
      {},
    ]);
  });

  it('says of a box its rows, its meter and what every scene does with it', async () => {
    const told = await explain('api');
    expect(told.endpoints).toContainEqual({ id: 'api.crear', method: 'POST', path: '/crear' });
    expect(told).toMatchObject({ element: { meter: 'cpu' } });
    expect(told.actions).toContainEqual({ scenario: 'normal', step: 0, actionPath: [1], do: 'set', on: 'api', look: {}, metrics: { cpu: 90 } });
    expect(told).toMatchObject({ connections: { in: [{ from: 'app', to: 'api.crear' }] } });
  });

  it.each([undefined, 'p'])('finds a row by box.row (page %s)', async (page) => {
    const told = await explain('api.crear', page, page === undefined ? TEXT : toOak(shopPages(true)));
    expect(told).toMatchObject({ id: 'api.crear', kind: 'endpoint' });
    expect(told.actions).toContainEqual({ tap: 'app', actionPath: [0], do: 'send', packet: 'pedido', path: ['app', 'api.crear', 'db'] });
    expect(told.container).toContainEqual({ kind: 'node', id: 'api', label: 'API' });
  });

  it('shows a table and a body, and who uses them', async () => {
    const table = await explain('dataset ventas');
    expect(table).toMatchObject({ kind: 'dataset', name: 'ventas', rowCount: 2, key: 'pais', columns: [{ name: 'pais', type: 'text' }, { name: 'total', type: 'number' }], rows: [['CL', 3], ['PE', 5]], editWith: ['dataset_edit'] });
    expect(table.usedBy).toContainEqual({ id: 'db', path: 'zones.0.nodes.2.table' });
    expect(table).not.toHaveProperty('more');
    const body = await explain('body pedido');
    expect(body).toMatchObject({ kind: 'body', format: 'json', text: '{"id":1}', editWith: ['body_edit'] });
    expect(body.usedBy).toHaveLength(3);
    expect(body.usedBy).toContainEqual({ packet: 'pedido' });
  });

  it('cuts a long table and a long body, and says how much is left out', async () => {
    const long: JsonObject = {
      ...SHOP,
      datasets: { ...(SHOP.datasets as JsonObject), ventas: { columns: [{ name: 'pais', type: 'text' }, { name: 'total', type: 'number' }], rows: Array.from({ length: 25 }, (_, i) => [`p${i}`, i]) } },
      bodies: { pedido: { format: 'text', text: 'x'.repeat(2500) } },
    };
    const table = await explain('dataset ventas', undefined, toOak(long));
    expect(table).toMatchObject({ rowCount: 25, more: 15 });
    expect(table.rows).toHaveLength(10);
    expect(await explain('body pedido', undefined, toOak(long))).toMatchObject({ text: 'x'.repeat(2000), more: 500 });
  });

  it('says that a body cannot be read in its format, and where', async () => {
    const broken: JsonObject = { ...SHOP, bodies: { pedido: { format: 'json', text: '{\n"id":' } } };
    expect(await explain('body pedido', undefined, toOak(broken))).toMatchObject({ problem: { code: 'json-syntax', line: expect.any(Number) as number } });
  });

  it.each(['dataset nada', 'dataset constructor', 'body __proto__'])('says that there is no %s', async (ref) => {
    await expect(explain(ref)).rejects.toThrow(/There is no/);
  });
});
