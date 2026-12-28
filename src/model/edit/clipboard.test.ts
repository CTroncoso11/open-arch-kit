import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { containerOf, edgeObjects, findNode, nodeIds } from 'oak-format/engine/model/ops.js';
import { CLIP_MARKER, copyPayload, parseClip, pasteClip, serializeClip } from './clipboard.js';

const flow: JsonObject = {
  type: 'flow',
  nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }, { id: 'c', label: 'C' }],
  edges: [{ from: 'a', to: 'b', label: 'sí' }, { from: 'b', to: 'c' }],
  lanes: [{ id: 'l1', nodes: ['a', 'b', 'c'] }, { id: 'l2', nodes: [] }],
};
const boxes = { a: { x: 0, y: 0, w: 100, h: 50 }, b: { x: 200, y: 0, w: 100, h: 50 }, c: { x: 400, y: 0, w: 100, h: 50 } };

describe('node clipboard', () => {
  it('copies the selected nodes, the edges between them and their boxes', () => {
    const clip = copyPayload(flow, ['a', 'b', 'ghost'], boxes);
    expect(clip).toEqual({
      marker: CLIP_MARKER,
      kind: 'flow',
      nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }],
      edges: [{ from: 'a', to: 'b', label: 'sí' }],
      boxes: { a: boxes.a, b: boxes.b },
    });
    expect(copyPayload(flow, ['ghost'], boxes)).toBeUndefined();
  });

  it('round-trips through text and ignores foreign text', () => {
    const clip = copyPayload(flow, ['a'], boxes);
    expect(clip && parseClip(serializeClip(clip))).toEqual(clip);
    expect(parseClip('hola')).toBeUndefined();
    expect(parseClip('{"marker":"otro","kind":"flow","nodes":[{"id":"a"}],"edges":[],"boxes":{}}')).toBeUndefined();
    expect(parseClip(`{"marker":"${CLIP_MARKER}","kind":"gantt","nodes":[{"id":"a"}],"edges":[],"boxes":{}}`)).toBeUndefined();
  });

  it('marks copies with the product name', () => {
    expect(CLIP_MARKER).toBe('open-arch-kit/nodes@1');
  });

  it('pastes with fresh ids at the origin, keeping internal edges, into the target lane', () => {
    const clip = copyPayload(flow, ['a', 'b'], boxes);
    if (!clip) throw new Error('sin copia');
    const { doc, ids } = pasteClip(flow, clip, { x: 1000, y: 500 }, { kind: 'lane', id: 'l2' });
    expect(ids).toEqual(['a-2', 'b-2']);
    expect(nodeIds(doc)).toEqual(['a', 'b', 'c', 'a-2', 'b-2']);
    expect(findNode(doc, 'b-2')).toEqual({ id: 'b-2', label: 'B' });
    expect(containerOf(doc, 'a-2')).toEqual({ kind: 'lane', id: 'l2' });
    expect(edgeObjects(doc)).toEqual([...edgeObjects(flow), { from: 'a-2', to: 'b-2', label: 'sí' }]);
    expect(doc.positions).toEqual({ 'a-2': { x: 1000, y: 504 }, 'b-2': { x: 1200, y: 504 } });
    const again = pasteClip(doc, clip, { x: 0, y: 0 }, { kind: 'root' });
    expect(again.ids).toEqual(['a-3', 'b-3']);
  });

  it('pastes ER entities with _ ids and keeps the copied ids intact', () => {
    const er: JsonObject = { type: 'er', entities: [{ id: 'cliente', label: 'Cliente', columns: [] }], relations: [] };
    const clip = copyPayload(er, ['cliente'], {});
    if (!clip) throw new Error('sin copia');
    const { doc, ids } = pasteClip(er, clip, { x: 100, y: 80 }, { kind: 'root' });
    expect(ids).toEqual(['cliente_2']);
    expect(nodeIds(doc)).toEqual(['cliente', 'cliente_2']);
    expect(findNode(doc, 'cliente_2')).toEqual({ id: 'cliente_2', label: 'Cliente', columns: [] });
  });

  it('carries state notes and refuses another diagram type', () => {
    const state: JsonObject = { type: 'state', states: [{ id: 'p', note: 'n' }] };
    const clip = copyPayload(state, ['p'], { p: { x: 0, y: 0, w: 100, h: 40 }, p__note: { x: 0, y: 80, w: 100, h: 30 } });
    if (!clip) throw new Error('sin copia');
    const r = pasteClip(state, clip, { x: 200, y: 0 }, { kind: 'root' });
    expect(r.doc.positions).toEqual({ 'p-2': { x: 200, y: 0 }, 'p-2__note': { x: 200, y: 80 } });
    expect(pasteClip(flow, clip, { x: 0, y: 0 }, { kind: 'root' })).toEqual({ doc: flow, ids: [], shapes: [], renamed: new Map() });
  });

  it('carries free shapes, alone or in their place among the nodes, with new ids and groups', () => {
    const doc: JsonObject = { ...flow, shapes: [{ id: 'r', kind: 'rect', x: 16, y: 80, width: 40, height: 40, group: 'g' }, { id: 's', kind: 'arrow', x: 0, y: 80, x2: 8, y2: 96, group: 'g' }] };
    const alone = copyPayload(doc, ['r'], {});
    if (!alone) throw new Error('sin copia');
    expect(pasteClip(doc, alone, { x: 116, y: 180 }, { kind: 'root' }).doc.shapes).toMatchObject([{ id: 'r' }, { id: 's' }, { id: 'r-2', x: 120, y: 184 }]);
    const both = copyPayload(doc, ['a', 'r', 's'], { a: { x: 0, y: 0, w: 100, h: 40 } });
    const clip = both && parseClip(serializeClip(both));
    if (!clip) throw new Error('sin copia');
    const r = pasteClip(doc, clip, { x: 200, y: 0 }, { kind: 'root' });
    expect(r).toMatchObject({ ids: ['a-2'], shapes: ['r-2', 's-2'], doc: { positions: { 'a-2': { x: 200, y: 0 } } } });
    expect(r.doc.shapes).toMatchObject([{}, {}, { x: 216, y: 80, group: 'g-2' }, { x: 200, x2: 208, group: 'g-2' }]);
  });

  it('takes along only the styles and colours that the selection uses, from any depth', () => {
    const state: JsonObject = {
      type: 'state',
      format: 2,
      colors: { marca: '#c33c00', otra: '#111111', tinta: '#222222' },
      styles: { node: { order: 1, shadow: 'soft' }, '.a': { order: 2, stroke: 'marca' }, '.b': { order: 3, stroke: 'otra' } },
      states: [{ id: 'p', states: [{ id: 'q', class: 'a', textColor: 'tinta' }] }, { id: 'r', class: 'b' }],
    };
    const clip = copyPayload(state, ['q'], {});
    expect(clip?.definitions).toEqual({ colors: { marca: '#c33c00', tinta: '#222222' }, styles: { '.a': { order: 2, stroke: 'marca' } } });
    expect(clip && parseClip(serializeClip(clip))).toEqual(clip);
    expect(copyPayload({ type: 'flow', nodes: [{ id: 'x' }] }, ['x'], {}, { colors: state.colors as Record<string, string>, styles: {} })).not.toHaveProperty('definitions');
    expect(copyPayload({ type: 'flow', nodes: [{ id: 'x', fill: 'otra' }] }, ['x'], {}, { colors: { otra: '#111111' }, styles: {} })?.definitions).toEqual({ colors: { otra: '#111111' }, styles: {} });
  });

  it('adds what is missing after the styles of the target, and nothing when nothing is pasted', () => {
    const source: JsonObject = { type: 'flow', format: 2, styles: { '.b': { order: 1, opacity: 0.5 }, '.a': { order: 2, opacity: 1 } }, nodes: [{ id: 'x', class: ['a', 'b'] }], edges: [] };
    const clip = copyPayload(source, ['x'], {});
    if (!clip) throw new Error('sin copia');
    const { doc } = pasteClip({ ...flow, format: 2, styles: { '.z': { order: 7, opacity: 0 } } }, clip, { x: 0, y: 0 }, { kind: 'root' });
    expect(doc.styles).toEqual({ '.z': { order: 7, opacity: 0 }, '.b': { order: 8, opacity: 0.5 }, '.a': { order: 9, opacity: 1 } });
    const er: JsonObject = { type: 'er', entities: [], relations: [] };
    expect(pasteClip(er, clip, { x: 0, y: 0 }, { kind: 'root' }).doc).toBe(er);
  });

  it('drops definitions of a foreign text that are badly written', () => {
    const text = JSON.stringify({
      marker: CLIP_MARKER, kind: 'flow', nodes: [{ id: 'a', class: 'x' }], edges: [], boxes: {},
      definitions: { colors: { mala: 'url(x)' }, styles: { '.x': { order: 1, fill: '</style>', opacity: 0.5 }, '.Y': { order: 1 }, node: { order: 1, opacity: 0 } } },
    });
    const clip = parseClip(text);
    if (!clip) throw new Error('sin copia');
    expect(pasteClip(flow, clip, { x: 0, y: 0 }, { kind: 'root' }).doc.styles).toEqual({ '.x': { order: 1, opacity: 0.5 } });
  });
});
