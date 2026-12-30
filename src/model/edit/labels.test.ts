import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { edgeAt, findLane, findNode, findZone } from 'oak-format/engine/model/ops.js';
import { labelSpec, labelStyle, setLabel } from './labels.js';

const flow: JsonObject = {
  type: 'flow',
  nodes: [{ id: 'nueva-accion', kind: 'action', label: 'Nueva acción' }, { id: 'b', label: 'B' }],
  edges: [{ from: 'nueva-accion', to: 'b' }],
  lanes: [{ id: 'l1', title: 'Cliente', nodes: ['nueva-accion', 'b'] }],
  positions: { 'nueva-accion': { x: 0, y: 0 } },
  comments: [{ id: 'c1', on: 'nueva-accion', by: 'x', at: '2026-01-01', text: 'ok' }],
};

describe('inline labels', () => {
  it('reads the label field of each element type', () => {
    expect(labelSpec(flow, { kind: 'node', id: 'b' })).toEqual({ key: 'label', text: 'B', multiline: true });
    expect(labelSpec(flow, { kind: 'edge', index: 0 })).toEqual({ key: 'label', text: '', multiline: true });
    expect(labelSpec(flow, { kind: 'lane', id: 'l1' })).toMatchObject({ key: 'title', text: 'Cliente', multiline: false });
    expect(labelSpec({ type: 'architecture', nodes: [{ id: 'api', title: 'API' }] }, { kind: 'node', id: 'api' })).toMatchObject({ key: 'title', text: 'API' });
    expect(labelSpec({ type: 'er', entities: [{ id: 'cliente' }] }, { kind: 'node', id: 'cliente' })).toEqual({ key: 'label', text: 'cliente', multiline: false, fallback: 'cliente' });
    expect(labelSpec({ type: 'architecture', zones: [{ id: 'z', title: 'Zona', nodes: [] }] }, { kind: 'zone', id: 'z' })).toMatchObject({ key: 'title', text: 'Zona' });
    expect(labelSpec({ type: 'state', states: [{ id: 'p', note: 'hola' }] }, { kind: 'node', id: 'p__note' })).toEqual({ key: 'note', text: 'hola', multiline: true });
    expect(labelSpec({ type: 'mindmap', root: { label: 'Centro', children: [{ label: 'Idea' }] } }, { kind: 'part', path: 'root.children.0' })?.text).toBe('Idea');
    expect(labelSpec(flow, { kind: 'node', id: 'ghost' })).toBeUndefined();
  });

  it('writes labels, folding line breaks of single-line fields and dropping empty ones', () => {
    expect(findNode(setLabel(flow, { kind: 'node', id: 'b' }, 'Pagar\ncon tarjeta').doc, 'b')?.label).toBe('Pagar\ncon tarjeta');
    expect(findLane(setLabel(flow, { kind: 'lane', id: 'l1' }, 'Tienda\nonline').doc, 'l1')?.title).toBe('Tienda online');
    expect(edgeAt(setLabel(flow, { kind: 'edge', index: 0 }, ' sí ').doc, 0)).toEqual({ from: 'nueva-accion', to: 'b', label: 'sí' });
    expect(findNode(setLabel(flow, { kind: 'node', id: 'b' }, '').doc, 'b')).toEqual({ id: 'b' });
    const er: JsonObject = { type: 'er', entities: [{ id: 'cliente', label: 'Cliente' }] };
    expect(findNode(setLabel(er, { kind: 'node', id: 'cliente' }, 'cliente').doc, 'cliente')).toEqual({ id: 'cliente' });
    const state: JsonObject = { type: 'state', states: [{ id: 'p' }, { id: 'c', states: [{ id: 'x' }] }] };
    expect(findNode(setLabel(state, { kind: 'node', id: 'p__note' }, 'x').doc, 'p')).toEqual({ id: 'p' });
    expect(findZone(setLabel(state, { kind: 'zone', id: 'c' }, 'Activo').doc, 'c')?.label).toBe('Activo');
    const mind: JsonObject = { type: 'mindmap', root: { label: 'Centro' } };
    expect(setLabel(mind, { kind: 'part', path: 'root' }, 'Plan').doc).toEqual({ type: 'mindmap', root: { label: 'Plan' } });
  });

  it('leaves the document alone when nothing changes', () => {
    expect(setLabel(flow, { kind: 'node', id: 'b' }, 'B').doc).toBe(flow);
    expect(setLabel(flow, { kind: 'node', id: 'ghost' }, 'x').doc).toBe(flow);
  });

  it('lets a fresh node id follow its label, with edges, lanes, positions and comments', () => {
    const r = setLabel(flow, { kind: 'node', id: 'nueva-accion' }, 'Validar pago', true);
    expect(r.id).toBe('validar-pago');
    expect(findNode(r.doc, 'validar-pago')?.label).toBe('Validar pago');
    expect(edgeAt(r.doc, 0)?.from).toBe('validar-pago');
    expect(findLane(r.doc, 'l1')?.nodes).toEqual(['validar-pago', 'b']);
    expect((r.doc.positions as JsonObject)['validar-pago']).toEqual({ x: 0, y: 0 });
    expect((r.doc.comments as JsonObject[])[0]?.on).toBe('validar-pago');
    expect(setLabel(flow, { kind: 'node', id: 'nueva-accion' }, 'B', true).id).toBe('b-2');
    expect(setLabel(flow, { kind: 'node', id: 'nueva-accion' }, 'Otra', false).id).toBe('nueva-accion');
  });

  it('follows the label with _ ids in ER diagrams', () => {
    const er: JsonObject = {
      type: 'er',
      entities: [{ id: 'entidad_2', columns: [] }, { id: 'otra', columns: [] }],
      relations: [{ from: 'entidad_2', to: 'otra' }],
    };
    const r = setLabel(er, { kind: 'node', id: 'entidad_2' }, 'Pedidos Cliente', true);
    expect(r.id).toBe('pedidos_cliente');
    expect(findNode(r.doc, 'pedidos_cliente')).toEqual({ id: 'pedidos_cliente', label: 'Pedidos Cliente', columns: [] });
    expect(edgeAt(r.doc, 0)).toEqual({ from: 'pedidos_cliente', to: 'otra' });
    const same: JsonObject = { type: 'er', entities: [{ id: 'pedidos_cliente', label: 'Pedidos Cliente', columns: [] }] };
    const untouched = setLabel(same, { kind: 'node', id: 'pedidos_cliente' }, 'Pedidos Cliente', true);
    expect(untouched.id).toBe('pedidos_cliente');
    expect(untouched.doc).toBe(same);
  });
});

describe('the texts of a Gantt', () => {
  const plan: JsonObject = { type: 'gantt', markers: [{ date: '2026-02-16', label: 'Salida' }], sections: [{ title: 'Uno', tasks: [{ id: 'a', name: 'Motor', duration: '1w' }] }] };

  it('the one of a task is its name, and the one of a date line is its label', () => {
    expect(labelSpec(plan, { kind: 'part', path: 'sections.0.tasks.0' })).toMatchObject({ key: 'name', text: 'Motor' });
    expect(labelSpec(plan, { kind: 'part', path: 'markers.0' })).toMatchObject({ key: 'label', text: 'Salida' });
  });

  it('an empty text stays, as the drawing needs them', () => {
    expect(setLabel(plan, { kind: 'part', path: 'sections.0.tasks.0' }, '').doc.sections).toEqual([{ title: 'Uno', tasks: [{ id: 'a', name: '', duration: '1w' }] }]);
    expect(setLabel(plan, { kind: 'part', path: 'markers.0' }, '').doc.markers).toEqual([{ date: '2026-02-16', label: '' }]);
  });
});

describe('labelStyle', () => {
  it('gives the text style of a node or a mind map idea, and the theme look (none) for titles and edge labels', () => {
    const doc: JsonObject = { ...flow, nodes: [{ id: 'b', label: 'B', align: 'right', font: 'serif', fill: '#ffffff' }] };
    expect(labelStyle(doc, { kind: 'node', id: 'b' })).toEqual({ align: 'right', font: 'serif' });
    expect(labelStyle(doc, { kind: 'lane', id: 'l1' })).toEqual({});
    expect(labelStyle(doc, { kind: 'edge', index: 0 })).toEqual({});
    const mind: JsonObject = { type: 'mindmap', root: { label: 'Raíz', valign: 'bottom' } };
    expect(labelStyle(mind, { kind: 'part', path: 'root' })).toEqual({ valign: 'bottom' });
  });
});
