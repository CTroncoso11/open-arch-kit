// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { JsonObject, Selection } from 'oak-format/engine/model/model.js';
import { useDoc } from '../../store/doc';
import { setupDom } from '../../test/setup-dom';
import { openPartDoc } from '../inspector/parts/test-utils';
import { drawNodeResizeGrips } from './node-resize';

setupDom();

beforeEach(() => {
  if (typeof CSS === 'undefined') vi.stubGlobal('CSS', { escape: (s: string) => s });
});

const FLOW: JsonObject = { type: 'flow', nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], edges: [] };
const MINDMAP: JsonObject = { type: 'mindmap', root: { label: 'Centro', children: [{ label: 'Hijo' }] } };
const SEQUENCE: JsonObject = { type: 'sequence', title: 'Secuencia', participants: [{ id: 'a', label: 'A' }], steps: [] };

function drawing(kind: string, body: string, zoom = 1): SVGSVGElement {
  document.body.innerHTML = `<svg data-oak="${kind}">${body}</svg>`;
  const svg = document.querySelector('svg');
  if (!svg) throw new Error('sin svg');
  const matrix = { a: zoom, b: 0, c: 0, d: zoom, e: 0, f: 0, inverse: () => matrix };
  Object.defineProperty(svg, 'getScreenCTM', { value: () => matrix });
  return svg;
}

const group = (attrs: string): string => `<g class="oak-node" ${attrs}><rect/></g>`;
const layer = (): SVGGElement => document.createElementNS('http://www.w3.org/2000/svg', 'g');
const nodeSel = (...ids: string[]): Selection => ({ kind: 'node', ids });
const grips = (el: Element): Element[] => [...el.querySelectorAll('.rsz')];
const centre = (el: Element): readonly [number, number] =>
  el.localName === 'circle'
    ? [Number(el.getAttribute('cx')), Number(el.getAttribute('cy'))]
    : [Number(el.getAttribute('x')) + Number(el.getAttribute('width')) / 2, Number(el.getAttribute('y')) + Number(el.getAttribute('height')) / 2];
const positions = (els: Element[]): Record<string, readonly [number, number]> =>
  Object.fromEntries(els.map((el) => [el.getAttribute('data-handle') ?? '', centre(el)]));

describe('grips de tamaño de nodos', () => {
  it('leaves out the grip in the middle of a side that has a port there', () => {
    openPartDoc(FLOW, 'flow');
    const port = (name: string, side: string, x: number, y: number): string => `<g class="oak-port" data-port="${name}" data-side="${side}"><circle cx="${x}" cy="${y}" r="4"/></g>`;
    const svg = drawing('flow', `<g class="oak-node" data-id="a" data-x="10" data-y="20" data-w="100" data-h="60"><rect/>${port('in', 'left', 10, 50)}${port('low', 'bottom', 30, 80)}</g>`);
    const target = layer();
    drawNodeResizeGrips(svg, target, nodeSel('a'));
    expect(Object.keys(positions(grips(target))).sort()).toEqual(['e', 'n', 'ne', 'nw', 's', 'se', 'sw']);
  });

  it('pone las ocho asas en las esquinas y los puntos medios de la caja de datos', () => {
    openPartDoc(FLOW, 'flow');
    const svg = drawing('flow', group('data-id="a" data-x="10" data-y="20" data-w="100" data-h="60"'));
    const target = layer();
    drawNodeResizeGrips(svg, target, nodeSel('a'));
    const els = grips(target);
    expect(els).toHaveLength(8);
    expect(positions(els)).toEqual({
      nw: [10, 20],
      n: [60, 20],
      ne: [110, 20],
      e: [110, 50],
      se: [110, 80],
      s: [60, 80],
      sw: [10, 80],
      w: [10, 50],
    });
    expect(els.every((el) => el.getAttribute('data-id') === 'a' && el.getAttribute('data-path') === null)).toBe(true);
  });

  it('dibuja barras alineadas con el borde en los lados y círculos en las esquinas', () => {
    openPartDoc(FLOW, 'flow');
    const svg = drawing('flow', group('data-id="a" data-x="10" data-y="20" data-w="100" data-h="60"'));
    const target = layer();
    drawNodeResizeGrips(svg, target, nodeSel('a'));
    const byHandle = Object.fromEntries(grips(target).map((el) => [el.getAttribute('data-handle') ?? '', el]));
    expect(['n', 'e', 's', 'w'].every((h) => byHandle[h]?.localName === 'rect')).toBe(true);
    expect(['nw', 'ne', 'se', 'sw'].every((h) => byHandle[h]?.localName === 'circle')).toBe(true);
    expect(Number(byHandle.n?.getAttribute('width'))).toBeGreaterThan(Number(byHandle.n?.getAttribute('height')));
    expect(Number(byHandle.e?.getAttribute('height'))).toBeGreaterThan(Number(byHandle.e?.getAttribute('width')));
  });

  it('deja solo el asa sureste cuando la caja se ve más chica que 40 px', () => {
    openPartDoc(FLOW, 'flow');
    const svg = drawing('flow', group('data-id="a" data-x="10" data-y="20" data-w="100" data-h="60"'), 0.2);
    const target = layer();
    drawNodeResizeGrips(svg, target, nodeSel('a'));
    expect(grips(target).map((el) => el.getAttribute('data-handle'))).toEqual(['se']);
  });

  it('no dibuja asas en notas adjuntas, selección múltiple, zonas ni otros dibujos de partes', () => {
    openPartDoc(FLOW, 'flow');
    const flow = drawing(
      'flow',
      group('data-id="a" data-x="0" data-y="0" data-w="80" data-h="40"') +
        group('data-id="b" data-x="100" data-y="0" data-w="80" data-h="40"') +
        '<g class="oak-zone" data-id="z" data-x="0" data-y="0" data-w="200" data-h="200"><rect/></g>',
    );
    const target = layer();
    drawNodeResizeGrips(flow, target, nodeSel('a', 'b'));
    drawNodeResizeGrips(flow, target, { kind: 'zone', id: 'z' });
    drawNodeResizeGrips(flow, target, nodeSel('z'));
    drawNodeResizeGrips(flow, target, { kind: 'lane', id: 'z' });
    expect(grips(target)).toHaveLength(0);

    openPartDoc({ type: 'state', states: [{ id: 'c', label: 'C', note: 'why' }], transitions: [] }, 'state');
    const state = drawing('state', group('data-id="c" data-x="0" data-y="0" data-w="80" data-h="40"') + group('data-id="c__note" data-x="0" data-y="100" data-w="60" data-h="30"'));
    drawNodeResizeGrips(state, target, nodeSel('c__note'));
    expect(grips(target)).toHaveLength(0);
    drawNodeResizeGrips(state, target, nodeSel('c'));
    expect(grips(target).length).toBeGreaterThan(0);
    target.replaceChildren();

    openPartDoc(SEQUENCE, 'sequence');
    const sequence = drawing('sequence', group('data-path="steps.0" data-x="0" data-y="0" data-w="80" data-h="40"'));
    drawNodeResizeGrips(sequence, target, nodeSel('steps.0'));
    expect(grips(target)).toHaveLength(0);
  });

  it('en un mapa mental usa data-path con la ruta seleccionada', () => {
    openPartDoc(MINDMAP, 'mindmap');
    const svg = drawing('mindmap', group('data-id="0" data-path="root" data-x="0" data-y="0" data-w="120" data-h="40"'));
    const target = layer();
    drawNodeResizeGrips(svg, target, nodeSel('root'));
    const els = grips(target);
    expect(els).toHaveLength(8);
    expect(els.every((el) => el.getAttribute('data-path') === 'root' && el.getAttribute('data-id') === null)).toBe(true);
  });

  it('no dibuja asas en vistas de solo lectura', () => {
    openPartDoc(FLOW, 'flow');
    const svg = drawing('flow', group('data-id="a" data-x="0" data-y="0" data-w="80" data-h="40"'));
    const target = layer();
    useDoc.setState({ access: 'view' });
    drawNodeResizeGrips(svg, target, nodeSel('a'));
    expect(grips(target)).toHaveLength(0);
    useDoc.setState({ access: 'edit', file: 'demo.mmd' });
    drawNodeResizeGrips(svg, target, nodeSel('a'));
    expect(grips(target)).toHaveLength(0);
  });
});
