import { describe, expect, it } from 'vitest';
import type { JsonObject } from '../model/index.js';
import { runCommand } from './run.js';

const CTX = { boxes: {}, now: '2026-12-26T00:00:00.000Z', author: { name: 'a', agent: true } };
const FLOW: JsonObject = { type: 'sankey', format: 3, nodes: [{ id: 'web', title: 'Web' }], links: [{ from: 'web', to: 'pagado', value: 120 }] };
const run = (doc: JsonObject, args: JsonObject) => runCommand(doc, { name: 'sankey_edit', args }, CTX);

describe('sankey_edit', () => {
  it('adds a link and the node that only its name says', () => {
    const made = run(FLOW, { action: 'add_link', from: 'pagado', to: 'Enviado hoy', value: 10 });
    expect(made.doc?.nodes).toEqual([{ id: 'web', title: 'Web' }, { id: 'enviado-hoy', title: 'Enviado hoy' }]);
    expect(made.doc?.links).toHaveLength(2);
  });

  it('refuses a loop and a value that is not above zero', () => {
    expect(run(FLOW, { action: 'add_link', from: 'pagado', to: 'web', value: 1 }).refused).toContain('volver');
    expect(run(FLOW, { action: 'set_link', index: 0, value: 0 }).refused).toBeTruthy();
  });

  it('takes the links of a deleted node with it', () => {
    expect(run(FLOW, { action: 'delete_node', id: 'Web' }).doc).toMatchObject({ nodes: [], links: [] });
  });

  it('links to a table and writes what is seen when it is taken off', () => {
    const table = { columns: [{ name: 'id', type: 'number' }, { name: 'a', type: 'text' }, { name: 'b', type: 'text' }], rows: [[1, 'x', 'y'], [2, 'x', 'z']] };
    const linked = run({ ...FLOW, datasets: { t: table } }, { action: 'data', data: { from: 't', steps: ['a', 'b'], count: true } }).doc ?? {};
    expect(linked).not.toHaveProperty('links');
    expect(run(linked, { action: 'add_node', title: 'n' }).refused).toBeTruthy();
    expect(run(linked, { action: 'data', data: null }).doc?.links).toEqual([
      { from: 'x', to: 'y', value: 1 },
      { from: 'x', to: 'z', value: 1 },
    ]);
  });

  it('keeps the titles that somebody wrote when a table is linked and taken off', () => {
    const table = { columns: [{ name: 'a', type: 'text' }, { name: 'b', type: 'text' }], rows: [['web', 'paid']] };
    const data = { from: 't', steps: ['a', 'b'], count: true };
    const linked = run({ ...FLOW, nodes: [{ id: 'web', title: 'Web site' }, { id: 'paid' }], links: [{ from: 'web', to: 'paid', value: 1 }], datasets: { t: table } }, { action: 'data', data }).doc ?? {};
    expect(linked.nodes).toEqual([{ id: 'web', title: 'Web site' }]);
    const written = run(linked, { action: 'data', data: null }).doc ?? {};
    expect(written.nodes).toEqual([{ id: 'web', title: 'Web site' }, { id: 'paid', title: 'paid' }]);
    expect(run(written, { action: 'data', data }).doc?.nodes).toEqual([{ id: 'web', title: 'Web site' }]);
  });
});
