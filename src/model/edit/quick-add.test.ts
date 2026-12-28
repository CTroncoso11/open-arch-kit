import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { containerOf, edgeAt, findNode } from 'oak-format/engine/model/ops.js';
import { itemSize } from '../../size/index.js';
import { itemLike, quickAdd } from './quick-add.js';

const STEP = itemSize({ type: 'flow' }, { type: 'flow', shape: 'decision' }) ?? { w: 0, h: 0 };
const centreOf = (corner: { x: number; y: number }) => ({ x: corner.x + STEP.w / 2, y: corner.y + STEP.h / 2 });

const flow: JsonObject = {
  type: 'flow',
  nodes: [{ id: 'ini', kind: 'start' }, { id: 'q', kind: 'decision', label: '¿Ok?' }],
  edges: [],
  lanes: [{ id: 'l1', nodes: ['ini'] }, { id: 'l2', nodes: ['q'] }],
};

describe('quick add', () => {
  it('creates a node of the same kind (start/end become steps)', () => {
    expect(itemLike(flow, 'q')).toEqual({ type: 'flow', shape: 'decision' });
    expect(itemLike(flow, 'ini')).toEqual({ type: 'flow', shape: 'action' });
    expect(itemLike({ type: 'architecture', nodes: [{ id: 'r', tech: 'cloud-run' }] }, 'r')).toEqual({ type: 'tech', key: 'cloud-run', title: 'cloud-run' });
    expect(itemLike({ type: 'class', classes: [{ id: 'I', stereotype: 'interface' }] }, 'I')).toEqual({ type: 'class', shape: 'interface' });
    expect(itemLike({ type: 'state', states: [{ id: 's', kind: 'end' }] }, 's')).toEqual({ type: 'state', shape: 'state' });
    expect(itemLike({ type: 'er', entities: [{ id: 'e' }] }, 'e')).toEqual({ type: 'entity' });
    expect(itemLike(flow, 'ghost')).toBeUndefined();
  });

  it('returns the catalog shape item for nodes made from new kinds', () => {
    const terminator: JsonObject = { type: 'flow', nodes: [{ id: 't', kind: 'terminator', label: 'Inicio' }], edges: [] };
    expect(itemLike(terminator, 't')).toEqual({ type: 'shape', id: 'flow-terminator' });
    const person: JsonObject = { type: 'architecture', nodes: [{ id: 'p', kind: 'person', title: 'Persona' }], edges: [] };
    expect(itemLike(person, 'p')).toEqual({ type: 'shape', id: 'c4-person' });
    const object: JsonObject = { type: 'class', classes: [{ id: 'o', kind: 'object', label: 'objeto: Clase' }], relations: [] };
    expect(itemLike(object, 'o')).toEqual({ type: 'shape', id: 'uml-object' });
    const enumeration: JsonObject = { type: 'class', classes: [{ id: 'e', stereotype: 'enumeration' }], relations: [] };
    expect(itemLike(enumeration, 'e')).toEqual({ type: 'shape', id: 'uml-enumeration' });
    expect(itemLike({ type: 'architecture', nodes: [{ id: 'b', title: 'Caja' }] }, 'b')).toEqual({ type: 'box' });
  });

  it('quick-adds a shape item using the catalog floor to centre it', () => {
    const boxes = { q: { x: 0, y: 100, w: 90, h: 46 } };
    const r = quickAdd(flow, 'q', { x: 200, y: 120 }, boxes, { type: 'shape', id: 'flow-terminator' });
    expect(r?.id).toBe('inicio');
    if (!r) return;
    expect(findNode(r.doc, 'inicio')).toEqual({ id: 'inicio', kind: 'terminator', label: 'Inicio' });
    expect((r.doc.positions as JsonObject).inicio).toEqual({ x: 144, y: 88 });
    expect(edgeAt(r.doc, r.edge)).toEqual({ from: 'q', to: 'inicio' });
  });

  it('adds it in the same container, at the corner, connected from the source', () => {
    const boxes = { ini: { x: 0, y: 0, w: 40, h: 40 }, q: { x: 0, y: 100, w: 160, h: 56 } };
    const r = quickAdd(flow, 'q', centreOf({ x: 240, y: 96 }), boxes);
    expect(r?.id).toBe('condicion');
    if (!r) return;
    expect(findNode(r.doc, 'condicion')).toEqual({ id: 'condicion', kind: 'decision', label: '¿Condición?' });
    expect(containerOf(r.doc, 'condicion')).toEqual({ kind: 'lane', id: 'l2' });
    expect(edgeAt(r.doc, r.edge)).toEqual({ from: 'q', to: 'condicion' });
    expect((r.doc.positions as JsonObject).condicion).toEqual({ x: 240, y: 96 });
    expect((r.doc.positions as JsonObject).ini).toEqual({ x: 0, y: 0 });
  });

  it('creates the chosen item and names it, the id following the name', () => {
    const boxes = { ini: { x: 0, y: 0, w: 40, h: 40 }, q: { x: 0, y: 100, w: 160, h: 56 } };
    const r = quickAdd(flow, 'q', centreOf({ x: 240, y: 96 }), boxes, { type: 'flow', shape: 'note' }, ' Revisar stock ');
    expect(r?.id).toBe('revisar-stock');
    if (!r) return;
    expect(findNode(r.doc, 'revisar-stock')).toMatchObject({ kind: 'note', label: 'Revisar stock' });
    expect(edgeAt(r.doc, r.edge)).toEqual({ from: 'q', to: 'revisar-stock' });
  });

  it('refuses a source that is not a node', () => {
    expect(quickAdd(flow, 'nadie', { x: 0, y: 0 }, {}, { type: 'flow', shape: 'action' })).toBeUndefined();
  });
});
