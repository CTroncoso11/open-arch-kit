import { describe, expect, it } from 'vitest';
import { edgePresetsFor, getAt, REFUSAL_TEXT, type JsonObject } from '../model/index.js';
import { runCommand } from './run.js';
import type { CommandCtx, CommandResult } from './types.js';

const CTX: CommandCtx = { boxes: {}, now: '2026-12-18T10:00:00.000Z', author: { name: 'Agente', agent: true } };

const FLOW: JsonObject = { type: 'flow', nodes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], edges: [{ from: 'a', to: 'b', via: [{ x: 1, y: 2 }, { x: 3, y: 4 }], labelAt: 0.2, exit: 'right' }] };
const ER: JsonObject = { type: 'er', entities: [{ id: 'u' }, { id: 'o' }], relations: [{ from: 'u', to: 'o', fromCard: '1', toCard: 'n' }] };

const run = (doc: JsonObject, name: string, args: unknown): CommandResult => runCommand(doc, { name, args }, CTX);

function changed(r: CommandResult): JsonObject {
  if (r.refused !== undefined) throw new Error(r.refused);
  if (!r.doc) throw new Error(`sin cambios: ${r.summary}`);
  return r.doc;
}

describe('connect', () => {
  it('adds an edge with kind and label and selects it', () => {
    const r = run(FLOW, 'connect', { from: 'b', to: 'c', label: 'sí' });
    expect(getAt(changed(r), 'edges.1')).toEqual({ from: 'b', to: 'c', label: 'sí' });
    expect(r.selection).toEqual({ kind: 'edge', index: 1 });
  });

  it('refuses duplicates, self-loops where the type forbids them and unknown nodes', () => {
    expect(run(FLOW, 'connect', { from: 'a', to: 'b' }).refused).toBe(REFUSAL_TEXT.duplicate);
    expect(run(FLOW, 'connect', { from: 'a', to: 'a' }).refused).toBe(REFUSAL_TEXT.self);
    expect(changed(run(ER, 'connect', { from: 'u', to: 'u' })).relations).toHaveLength(2);
    expect(run(FLOW, 'connect', { from: 'a', to: 'zz' }).refused).toBe('No existe el elemento "zz".');
  });

  it('adds markers, line, multiplicities and roles to a new edge', () => {
    const doc = changed(
      run(FLOW, 'connect', {
        from: 'b',
        to: 'c',
        start: 'circle',
        end: 'open',
        line: 'dotted',
        fromCard: '1',
        toCard: '0..*',
        fromRole: 'cliente',
        toRole: 'proveedor',
      }),
    );
    expect(getAt(doc, 'edges.1')).toEqual({
      from: 'b',
      to: 'c',
      start: 'circle',
      end: 'open',
      line: 'dotted',
      fromCard: '1',
      toCard: '0..*',
      fromRole: 'cliente',
      toRole: 'proveedor',
    });
  });

  it('connects class relations with kinds and roles and refuses unknown presets', () => {
    const CLS: JsonObject = { type: 'class', classes: [{ id: 'A' }, { id: 'B' }], relations: [] };
    const doc = changed(run(CLS, 'connect', { from: 'A', to: 'B', kind: 'include', fromRole: 'base', toRole: 'incluido' }));
    expect(getAt(doc, 'relations.0')).toMatchObject({ from: 'A', to: 'B', kind: 'include', fromRole: 'base', toRole: 'incluido' });
    expect(run(FLOW, 'connect', { from: 'b', to: 'c', preset: 'no-existe' }).refused).toMatch(/no existe el preset/);
    expect(run(CLS, 'connect', { from: 'A', to: 'B', preset: 'no-existe' }).refused).toMatch(/no existe el preset/);
  });

  it('refuses a connection kind that does not belong to the diagram and lists the valid ones', () => {
    const cls: JsonObject = { type: 'class', classes: [{ id: 'A' }, { id: 'B' }], relations: [] };
    const badClass = run(cls, 'connect', { from: 'A', to: 'B', kind: '' });
    expect(badClass.refused).toMatch(/^connect: /);
    expect(badClass.refused).toContain('inheritance');
    expect(badClass.refused).toContain('association');
    const badFlow = run(FLOW, 'connect', { from: 'b', to: 'c', kind: 'inheritance' });
    expect(badFlow.refused).toContain('flow');
    expect(badFlow.refused).toContain('sync');
    expect(run(ER, 'connect', { from: 'u', to: 'o', kind: 'sync' }).refused).toMatch(/^connect: er no admite/);
  });

  it('applies edge and relation presets when the catalog provides them', () => {
    const preset = edgePresetsFor('flow').find((p) => p.edge !== undefined);
    if (preset) {
      const doc = changed(run(FLOW, 'connect', { from: 'b', to: 'c', preset: preset.id }));
      const edge = getAt(doc, 'edges.1') as JsonObject;
      for (const [key, value] of Object.entries(preset.edge ?? {})) {
        if (key !== 'kind') expect(edge[key]).toBe(value);
      }
    }
    const rel = edgePresetsFor('class').find((p) => p.relation !== undefined);
    if (rel?.relation) {
      const CLS: JsonObject = { type: 'class', classes: [{ id: 'A' }, { id: 'B' }], relations: [] };
      const doc = changed(run(CLS, 'connect', { from: 'A', to: 'B', preset: rel.id }));
      expect(getAt(doc, 'relations.0')).toMatchObject({ kind: rel.relation });
    }
  });
});

describe('reverse_edge', () => {
  it('swaps ends, cardinalities and the manual path', () => {
    expect(getAt(changed(run(FLOW, 'reverse_edge', { id: 'a->b' })), 'edges.0')).toEqual({ from: 'b', to: 'a', via: [{ x: 3, y: 4 }, { x: 1, y: 2 }], labelAt: 0.8, enter: 'right' });
    expect(getAt(changed(run(ER, 'reverse_edge', { id: 'relations.0' })), 'relations.0')).toEqual({ from: 'o', to: 'u', fromCard: 'n', toCard: '1' });
    expect(run(FLOW, 'reverse_edge', { id: 'a' }).refused).toBe('reverse_edge: "a" no es una conexión.');
  });
});

describe('reconnect_edge', () => {
  it('moves one end, drops the manual path and sets the side', () => {
    const doc = changed(run(FLOW, 'reconnect_edge', { id: 'a->b', end: 'to', node: 'c', side: 'top' }));
    expect(getAt(doc, 'edges.0')).toEqual({ from: 'a', to: 'c', exit: 'right', enter: 'top' });
  });

  it('refuses self-loops and duplicates with the editor texts', () => {
    expect(run(FLOW, 'reconnect_edge', { id: 'a->b', end: 'to', node: 'a' }).refused).toBe(REFUSAL_TEXT.self);
    const two: JsonObject = { ...FLOW, edges: [{ from: 'a', to: 'b' }, { from: 'a', to: 'c' }] };
    expect(run(two, 'reconnect_edge', { id: 'a->c', end: 'to', node: 'b' }).refused).toBe(REFUSAL_TEXT.duplicate);
    expect(run(FLOW, 'reconnect_edge', { id: 'a->b', end: 'side', node: 'c' }).refused).toMatch(/^reconnect_edge: end:/);
  });
});

describe('edge_route', () => {
  it('sets rounded via points and clears them with null or an empty list', () => {
    const withVia = changed(run(FLOW, 'edge_route', { id: 'a->b', via: [{ x: 10.6, y: 20.2 }, { x: 30.4, y: 40.8 }] }));
    expect(getAt(withVia, 'edges.0.via')).toEqual([{ x: 11, y: 20 }, { x: 30, y: 41 }]);
    expect(getAt(changed(run(FLOW, 'edge_route', { id: 'a->b', via: null })), 'edges.0')).toEqual({ from: 'a', to: 'b', labelAt: 0.2, exit: 'right' });
    expect(getAt(changed(run(FLOW, 'edge_route', { id: 'edges.0', via: [] })), 'edges.0')).toEqual({ from: 'a', to: 'b', labelAt: 0.2, exit: 'right' });
  });

  it('sets and clears fixed exit and enter sides independently', () => {
    const doc = changed(run(FLOW, 'edge_route', { id: 'a->b', exit: 'left', enter: 'top' }));
    expect(getAt(doc, 'edges.0')).toMatchObject({ exit: 'left', enter: 'top', via: [{ x: 1, y: 2 }, { x: 3, y: 4 }] });
    expect(getAt(changed(run(FLOW, 'edge_route', { id: 'a->b', exit: null, enter: null })), 'edges.0')).toEqual({
      from: 'a',
      to: 'b',
      via: [{ x: 1, y: 2 }, { x: 3, y: 4 }],
      labelAt: 0.2,
    });
  });

  it('moves labelAt along the edge, rounds and clears it to center', () => {
    expect(getAt(changed(run(FLOW, 'edge_route', { id: 'a->b', labelAt: 0.126 })), 'edges.0.labelAt')).toBe(0.13);
    expect(getAt(changed(run(FLOW, 'edge_route', { id: 'a->b', labelAt: 0.999 })), 'edges.0.labelAt')).toBe(1);
    const centered = changed(run(FLOW, 'edge_route', { id: 'a->b', labelAt: null }));
    expect(getAt(centered, 'edges.0')).not.toHaveProperty('labelAt');
  });

  it('resets the whole manual path without touching style, label or kind', () => {
    const doc = changed(run(FLOW, 'edge_route', { id: 'a->b', reset: true }));
    expect(getAt(doc, 'edges.0')).toEqual({ from: 'a', to: 'b' });
    const edge: JsonObject = {
      type: 'flow',
      nodes: [{ id: 'a' }, { id: 'b' }],
      edges: [{ from: 'a', to: 'b', label: 'x', route: 'curved', kind: 'sync', via: [{ x: 5, y: 6 }], exit: 'left', enter: 'right', labelAt: 0.4 }],
    };
    expect(getAt(changed(run(edge, 'edge_route', { id: 'edges.0', reset: true })), 'edges.0')).toEqual({ from: 'a', to: 'b', label: 'x', route: 'curved', kind: 'sync' });
  });

  it('returns no change when the values already match or there is no manual path to reset', () => {
    const same = run(FLOW, 'edge_route', { id: 'a->b', via: [{ x: 1, y: 2 }, { x: 3, y: 4 }], exit: 'right', labelAt: 0.2 });
    expect(same.doc).toBeUndefined();
    expect(same.summary).toMatch(/^Sin cambios: /);
    const plain: JsonObject = { type: 'flow', nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ from: 'a', to: 'b' }] };
    expect(run(plain, 'edge_route', { id: 'a->b', reset: true }).doc).toBeUndefined();
    expect(run(plain, 'edge_route', { id: 'a->b', exit: null }).doc).toBeUndefined();
  });

  it('works on ER relations and returns the edge selection', () => {
    const r = run(ER, 'edge_route', { id: 'relations.0', exit: 'bottom', enter: 'top' });
    const doc = changed(r);
    expect(getAt(doc, 'relations.0')).toEqual({ from: 'u', to: 'o', fromCard: '1', toCard: 'n', exit: 'bottom', enter: 'top' });
    expect(r.selection).toEqual({ kind: 'edge', index: 0 });
  });

  it('refuses missing or combined args, non-edges, free arrows and schema errors', () => {
    expect(run(FLOW, 'edge_route', { id: 'a->b' }).refused).toMatch(/al menos un campo/);
    expect(run(FLOW, 'edge_route', { id: 'a->b', reset: true, via: [] }).refused).toMatch(/reset no se combina/);
    expect(run(FLOW, 'edge_route', { id: 'a', via: [] }).refused).toBe('edge_route: "a" no es una conexión.');
    expect(run(FLOW, 'edge_route', { id: 'z->a', via: [] }).refused).toBe('No existe la conexión z -> a.');
    const ARROW: JsonObject = { type: 'flow', nodes: [], shapes: [{ id: 'flecha', kind: 'arrow', x: 0, y: 0, x2: 20, y2: 10 }], edges: [] };
    expect(run(ARROW, 'edge_route', { id: 'flecha', via: [] })).toMatchObject({ refused: expect.stringMatching(/flecha libre/), instead: ['style {route}'] });
    expect(run(FLOW, 'edge_route', { id: 'a->b', labelAt: 1.5 }).refused).toMatch(/^edge_route: labelAt:/);
    expect(run(FLOW, 'edge_route', { id: 'a->b', via: Array.from({ length: 65 }, () => ({ x: 0, y: 0 })) }).refused).toMatch(/^edge_route: via:/);
  });
});
