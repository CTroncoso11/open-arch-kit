// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CLIP_MARKER } from '../../../../src/model/edit/clipboard.ts';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { edgeObjects, findNode, nodeIds } from 'oak-format/engine/model/ops.js';
import { canRead } from 'oak-format/engine/read-diagram.js';
import { useDoc } from '../../store/doc';
import { useSelection } from '../../store/selection';
import { setupDom } from '../../test/setup-dom';
import { docNow } from '../inspector/parts/test-utils';
import { stage, type Stage } from './canvas-fixture';
import { bindClipboard } from './clipboard';
import { setActiveCanvas } from './registry';

setupDom();

let st: Stage;
let unbind: () => void;
let system = '';

function fire(type: 'copy' | 'cut' | 'paste', target: EventTarget = document.body): boolean {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'clipboardData', {
    value: { setData: (_: string, v: string) => (system = v), getData: () => system },
  });
  target.dispatchEvent(e);
  return e.defaultPrevented;
}

const pos = (): JsonObject => (docNow().positions ?? {}) as JsonObject;

beforeEach(() => {
  st = stage();
  system = '';
  unbind = bindClipboard(document);
  useSelection.getState().select({ kind: 'node', ids: ['a', 'b'] });
});

afterEach(() => {
  unbind();
  setActiveCanvas(undefined);
});

describe('copy / cut / paste on the canvas', () => {
  it('copies nodes with their internal edges as marked JSON', () => {
    expect(fire('copy')).toBe(true);
    const payload = JSON.parse(system) as JsonObject;
    expect(payload.marker).toBe(CLIP_MARKER);
    expect(payload.edges).toEqual([{ from: 'a', to: 'b', label: 'sí' }]);
  });

  it('pastes centred on the pointer with fresh ids, as one undo step', () => {
    fire('copy');
    st.pointer = { x: 600, y: 300 };
    const before = useDoc.getState().past.length;
    expect(fire('paste')).toBe(true);
    expect(nodeIds(docNow())).toEqual(['a', 'b', 'c', 'a-2', 'b-2']);
    expect(pos()['a-2']).toEqual({ x: 448, y: 272 });
    expect(pos()['b-2']).toEqual({ x: 648, y: 272 });
    expect(edgeObjects(docNow())[2]).toEqual({ from: 'a-2', to: 'b-2', label: 'sí' });
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: ['a-2', 'b-2'] });
    expect(st.followed).toEqual([['a-2', 'b-2']]);
    expect(useDoc.getState().past.length).toBe(before + 1);
    useDoc.getState().undo();
    expect(nodeIds(docNow())).toEqual(['a', 'b', 'c']);
  });

  it('pastes next to the copied nodes when the pointer is off the canvas, further each time', () => {
    fire('copy');
    fire('paste');
    fire('paste');
    expect(pos()['a-2']).toEqual({ x: 24, y: 24 });
    expect(pos()['a-3']).toEqual({ x: 48, y: 48 });
  });

  it('cut removes the nodes; foreign text and typing are left alone', () => {
    expect(fire('cut')).toBe(true);
    expect(nodeIds(docNow())).toEqual(['c']);
    system = 'texto de otra app';
    expect(fire('paste')).toBe(false);
    expect(nodeIds(docNow())).toEqual(['c']);
    const input = document.createElement('input');
    document.body.appendChild(input);
    useSelection.getState().select({ kind: 'node', ids: ['c'] });
    expect(fire('copy', input)).toBe(false);
    expect(findNode(docNow(), 'c')).toBeDefined();
  });

  it('takes the shared style of its file from a page to a diagram that does not have it', () => {
    const shared = { colors: { marca: '#c33c00' }, styles: { '.x': { order: 1, fill: 'marca' } } };
    stage({ type: 'pages', format: 2, ...shared, pages: [{ id: 'p', name: 'P', diagram: { type: 'flow', nodes: [{ id: 'a', class: 'x' }], edges: [] } }] });
    useSelection.getState().select({ kind: 'node', ids: ['a'] });
    fire('copy');
    stage({ type: 'flow', nodes: [{ id: 'b' }], edges: [] });
    fire('paste');
    expect(docNow()).toMatchObject({ format: 2, ...shared, nodes: [{ id: 'b' }, { id: 'a', class: 'x' }] });
  });

  describe('what the copied pieces name of the movement', () => {
    const latido: JsonObject = { durationMs: 600, frames: [{ at: 0, scale: 1 }, { at: 50, shadowColor: 'marca' }] };
    const caja = '<svg viewBox="0 0 8 8"><path d="M0 0h8v8z"/></svg>';
    const FILE: JsonObject = {
      type: 'flow',
      format: 2,
      colors: { marca: '#c33c00', otro: '#00aa77' },
      styles: { '.vivo': { order: 1, motion: 'latido' } },
      motions: { latido, giro: { durationMs: 400, frames: [{ at: 0, rotate: 5 }] } },
      packets: { pedido: { label: 'Pedido', icon: 'own:caja' }, nadie: { size: 20 } },
      icons: { caja, sola: caja },
      nodes: [{ id: 'a', class: 'vivo' }, { id: 'b' }, { id: 'c', motion: 'giro' }],
      edges: [{ from: 'a', to: 'b', carry: 'pedido' }],
    };
    const used = { colors: { marca: '#c33c00' }, styles: FILE.styles, motions: { latido }, packets: { pedido: { label: 'Pedido', icon: 'own:caja' } }, icons: { caja } };
    const copyTo = (target: JsonObject): JsonObject => {
      stage(FILE);
      useSelection.getState().select({ kind: 'node', ids: ['a', 'b'] });
      fire('copy');
      stage(target);
      expect(fire('paste')).toBe(true);
      return docNow();
    };

    it('comes along, also what a style, a packet and an animation name, and nothing else', () => {
      const pasted = copyTo({ type: 'flow', nodes: [{ id: 'x' }], edges: [] });
      expect(pasted).toMatchObject({ format: 2, nodes: [{ id: 'x' }, { id: 'a', class: 'vivo' }, { id: 'b' }], edges: [{ from: 'a', to: 'b', carry: 'pedido' }] });
      const { colors, styles, motions, packets, icons } = pasted;
      expect({ colors, styles, motions, packets, icons }).toEqual(used);
      expect(canRead(pasted)).toBe(true);
    });

    it('does not change what the other file has with the same name', () => {
      const own = { motions: { latido: { durationMs: 900, frames: [{ at: 0, opacity: 0.5 }] } }, packets: { pedido: { size: 40 } }, icons: { caja: caja.replace('8v8', '4v4') } };
      const pasted = copyTo({ type: 'flow', format: 2, ...own, nodes: [{ id: 'x' }], edges: [] });
      expect(pasted).toMatchObject(own);
      expect(Object.keys(pasted.motions as JsonObject)).toEqual(['latido']);
      expect(canRead(pasted)).toBe(true);
    });

    it('does not repeat in a page what its file already has', () => {
      const { colors, styles, motions, packets, icons } = FILE;
      const pages: JsonObject = { type: 'pages', format: 2, ...{ colors, styles, motions, packets, icons }, pages: [{ id: 'p', name: 'P', diagram: { type: 'flow', nodes: [{ id: 'x' }], edges: [] } }] } as JsonObject;
      const pasted = copyTo(pages);
      expect(pasted.nodes).toHaveLength(3);
      for (const key of ['colors', 'styles', 'motions', 'packets', 'icons']) expect(pasted).not.toHaveProperty(key);
    });
  });

  it('refuses a paste into another diagram type', () => {
    fire('copy');
    stage({ type: 'er', entities: [{ id: 'x' }] }, '', 'er');
    expect(fire('paste')).toBe(true);
    expect(nodeIds(docNow())).toEqual(['x']);
  });
});
