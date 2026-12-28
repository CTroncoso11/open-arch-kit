import { describe, expect, it } from 'vitest';
import type { JsonObject } from '../model/index.js';
import { paintOrder } from 'oak-format/engine/stacking.js';
import { runCommand, runCommands } from './run.js';
import type { CommandCtx, CommandResult } from './types.js';

const CTX: CommandCtx = { boxes: {}, now: '2026-12-18T10:00:00.000Z', author: { name: 'Agente', agent: true } };

const STACK: JsonObject = {
  type: 'flow',
  nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }, { id: 'c', label: 'C' }],
  edges: [{ from: 'a', to: 'b' }],
  shapes: [{ id: 'bg', kind: 'rect', x: 0, y: 0, width: 40, height: 40 }],
};

const order = (doc: JsonObject, ids: string[], to: string): CommandResult => runCommand(doc, { name: 'order', args: { ids, to } }, CTX);

function changed(r: CommandResult): JsonObject {
  if (r.refused !== undefined) throw new Error(r.refused);
  if (!r.doc) throw new Error(`sin cambios: ${r.summary}`);
  return r.doc;
}

const zOf = (doc: JsonObject): Record<string, unknown> =>
  Object.fromEntries(
    [...(Array.isArray(doc.nodes) ? doc.nodes : []), ...(Array.isArray(doc.shapes) ? doc.shapes : [])].flatMap((e) =>
      typeof e === 'object' && e !== null && !Array.isArray(e) && typeof e.id === 'string' ? [[e.id, e.z]] : [],
    ),
  );

describe('order', () => {
  it('brings to front, sends to back and moves one level, writing only the z that change', () => {
    const front = order(STACK, ['a'], 'front');
    expect(front.summary).toBe('a queda al frente (z 1)');
    let doc = changed(front);
    expect(zOf(doc)).toMatchObject({ a: 1 });
    expect(paintOrder(doc)).toEqual(['b', 'c', 'bg', 'a']);
    doc = changed(order(doc, ['c'], 'back'));
    expect(zOf(doc).c).toBe(-1);
    expect(paintOrder(doc)).toEqual(['c', 'b', 'bg', 'a']);
    doc = changed(order(doc, ['a'], 'backward'));
    expect(paintOrder(doc)).toEqual(['c', 'b', 'a', 'bg']);
    expect(order(doc, ['b'], 'forward').summary).toMatch(/^b sube un nivel/);
  });

  it('keeps the relative order of several ids sent to the front', () => {
    const r = order(STACK, ['b', 'a'], 'front');
    expect(r.summary).toMatch(/^a, b quedan al frente/);
    expect(paintOrder(changed(r))).toEqual(['c', 'bg', 'a', 'b']);
    expect(r.selection).toEqual({ kind: 'node', ids: ['a', 'b'] });
  });

  it('changes nothing when the elements are already there, and z back to 0 is removed', () => {
    const noop = order(STACK, ['bg'], 'front');
    expect(noop.doc).toBeUndefined();
    expect(noop.summary).toMatch(/^Sin cambios: bg ya está arriba/);
    const r = runCommands(
      STACK,
      [
        { name: 'order', args: { ids: ['a'], to: 'front' } },
        { name: 'order', args: { ids: ['b'], to: 'front' } },
        { name: 'style', args: { ids: ['a', 'b'], z: null } },
      ],
      CTX,
    );
    expect(zOf(r.doc ?? {})).toEqual({ a: undefined, b: undefined, c: undefined, bg: undefined });
  });

  it('refuses forward or backward with several ids, unknown ids and elements that do not stack', () => {
    expect(order(STACK, ['a', 'b'], 'forward').refused).toMatch(/exactamente un id/);
    expect(order(STACK, ['fantasma'], 'front').refused).toContain('no existe el elemento "fantasma"');
    expect(order(STACK, ['edges.0'], 'front').refused).toBeDefined();
    expect(order({ ...STACK, lanes: [{ id: 'l', nodes: ['a'] }] }, ['l'], 'front').refused).toMatch(/no se apila/);
  });
});
