import { describe, expect, it } from 'vitest';
import type { JsonObject } from '../model/index.js';
import { runCommand } from './run.js';

const CTX = { boxes: {}, now: '2026-12-26T00:00:00.000Z', author: { name: 'a', agent: true } };
const ARCH: JsonObject = { type: 'architecture', nodes: [{ id: 'api', title: 'API' }], edges: [] };
const run = (doc: JsonObject, args: JsonObject) => runCommand(doc, { name: 'chart_shape', args }, CTX);

describe('chart_shape', () => {
  it('puts a chart with sample data beside the diagram, in format 3', () => {
    const made = run(ARCH, { action: 'insert' });
    expect(made.doc).toMatchObject({ format: 3, datasets: { ventas: {} }, shapes: [{ kind: 'chart', chart: 'bar', data: { from: 'ventas', by: 'producto', sum: 'total' } }] });
  });

  it('fits the query to the new kind', () => {
    const made = run(ARCH, { action: 'insert' });
    const id = made.touched[0] ?? '';
    const next = run(made.doc ?? {}, { action: 'set', id, kind: 'scatter' });
    expect(next.doc).toMatchObject({ shapes: [{ chart: 'scatter', data: { from: 'ventas', x: 'unidades', y: 'total', color: 'producto' } }] });
    expect(run(next.doc ?? {}, { action: 'set', id, kind: 'bar' }).doc).toMatchObject({ shapes: [{ chart: 'bar', data: { from: 'ventas', by: 'producto', sum: 'total' } }] });
  });

  it('keeps the table of a query that does not say it, and refuses a query that cannot be read', () => {
    const made = run(ARCH, { action: 'insert' });
    const id = made.touched[0] ?? '';
    const doc = made.doc ?? {};
    expect(run(doc, { action: 'set', id, data: { by: 'ciudad', count: true } }).doc).toMatchObject({ shapes: [{ data: { from: 'ventas', by: 'ciudad', count: true } }] });
    const unreadable: JsonObject[] = [{}, { by: 'ciudad', max: true }, { by: 3 }, { by: 'ciudad', sum: 'total', avg: 'total' }, { by: 'ciudad', otro: 1 }];
    for (const data of unreadable) {
      expect(run(doc, { action: 'set', id, data }).refused, JSON.stringify(data)).toBeTruthy();
      expect(run(doc, { action: 'insert', data: { from: 'ventas', ...data } }).refused, JSON.stringify(data)).toBeTruthy();
    }
  });

  it('refuses a shape that is not a chart', () => {
    expect(run(ARCH, { action: 'set', id: 'nada', kind: 'pie' }).refused).toBeTruthy();
  });
});
