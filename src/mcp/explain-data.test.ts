import { describe, expect, it } from 'vitest';
import { toOak } from 'oak-format/engine/dsl/index.js';
import { loadDoc } from '../doc-text.js';
import { toJson } from '../json-value.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import type { JsonObject } from '../model/index.js';
import { SHOP, shopPages } from '../test-utils/shop.js';
import { explainRef } from './explain-ref.js';

const TEXT = toOak(SHOP);
function explain(ref: string, page?: string, text = TEXT): Promise<string> {
  const doc = loadDoc(text, 'compra.oak');
  return explainRef({ doc, data: toJson(doc.data) }, page, ref);
}

describe('explain_element of a file with data', () => {
  it('tells the scenarios and the taps after the animation, with their times and lines', async () => {
    const said = await explain('animate');
    expect(said).toMatch(/^Animación scene · 1 paso .*2 escenarios · 2 piezas que se tocan/);
    expect(said).toMatch(/Escenario normal "Normal" · 1800 ms · espera 201.*línea \d+\n/);
    expect(said).toContain('[1] set api [cpu: 90] · 0 a 250 ms');
    expect(said).toMatch(/Al tocar api\.ver · 400 ms/);
  });

  it('tells the data of a scenario, where each one is seen and when it changes', async () => {
    const [normal, ...others] = objects(SHOP.scenarios);
    const doc: JsonObject = { ...SHOP, scenarios: [{ ...normal, data: { stock: 3, total: 9, pago: 'visa' }, seen: { stock: { on: 'db' }, total: { travels: true } }, steps: [{ actions: [{ do: 'value', data: 'stock', to: 2 }] }] }, ...others] };
    const said = await explain('animate', undefined, toOak(doc));
    expect(said).toMatch(/Escenario normal "Normal" · datos stock: 3 \(en db\), total: 9 \(en el paquete\), pago: visa · 400 ms/);
    expect(said).toMatch(/\[0\] value stock 2 · 0 a 400 ms · línea \d+/);
  });

  it('says of a box its rows, its meter and what every scene does with it', async () => {
    const said = await explain('api');
    expect(said).toContain('api.crear · POST /crear');
    expect(said).toContain('meter: cpu');
    expect(said).toContain('escenario normal, paso 0 [1] set api [cpu: 90]');
    expect(said).toContain('app → api.crear');
  });

  it.each([undefined, 'p'])('finds a row by box.row (page %s)', async (page) => {
    const said = await explain('api.crear', page, page === undefined ? TEXT : toOak(shopPages(true)));
    expect(said).toMatch(/^api\.crear · endpoint/);
    expect(said).toContain('al tocar app [0] send pedido app -> api.crear -> db');
    expect(said).toContain('› nodo api');
  });

  it('shows a table and a body, and who uses them', async () => {
    const table = await explain('dataset ventas');
    expect(table).toMatch(/^dataset ventas · 2 filas · la clave es pais\nColumnas: pais \(text\), total \(number\)/);
    expect(table).toContain('- db · zones.0.nodes.2.table');
    expect(await explain('body pedido')).toMatch(/Lo usan \(3\)/);
  });

  it.each(['dataset nada', 'dataset constructor', 'body __proto__'])('says that there is no %s', async (ref) => {
    await expect(explain(ref)).rejects.toThrow(/No existe/);
  });
});
