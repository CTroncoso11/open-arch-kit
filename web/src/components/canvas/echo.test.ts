// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { resolveLook } from 'oak-format/engine/model/look/resolve.js';
import { findShape, shapeBox } from 'oak-format/engine/model/shapes.js';
import { nodeSize } from '../../../../src/size/index.ts';
import { currentResolved, useDoc } from '../../store/doc';
import { setupDom } from '../../test/setup-dom';
import { docNow } from '../inspector/parts/test-utils';
import { addFreeEntry, addItemAt } from './actions';
import { stage } from './canvas-fixture';
import { bodyOf } from './drawn-turn';
import { echoElement, echoJoin } from './echo';
import { joinRoute } from './join-aim';
import { nextSpot, quickAddFrom } from './node-actions';
import { newNodeSize } from './place-new';

setupDom();

const ROOT = { kind: 'root' } as const;
const STYLES: JsonObject = {
  node: { order: 1, fontSize: 24 },
  shape: { order: 2, fontSize: 24 },
  '.critico': { order: 3, fill: '#fde8e8', stroke: 'marca', color: 'marca', weight: 5, line: 'dotted' },
};
const LOOK: JsonObject = { format: 2, colors: { marca: '#c33c00' }, styles: STYLES };
const flow = (cls: JsonObject = { class: 'critico' }): JsonObject => ({
  type: 'flow',
  nodes: [{ id: 'n', label: 'Pedido', ...cls }],
  edges: [],
  positions: { n: { x: 0, y: 0 } },
  shapes: [{ id: 's', kind: 'rect', x: 400, y: 0, width: 120, height: 60, ...cls }],
});
const own = (cls?: JsonObject): JsonObject => ({ ...flow(cls), ...LOOK });
const paged = (): JsonObject => ({ type: 'pages', ...LOOK, pages: [{ id: 'uno', name: 'Uno', diagram: { type: 'flow', nodes: [], edges: [] } }, { id: 'dos', name: 'Dos', diagram: flow() }] });

function show(doc: JsonObject, page = ''): SVGSVGElement {
  const { svg } = stage(doc, '');
  useDoc.setState({ page });
  return svg;
}

function echoed(svg: SVGSVGElement, id: string): Element {
  echoElement(id);
  const g = svg.querySelector(`[data-id="${id}"]`);
  if (!g) throw new Error(`sin ${id}`);
  return g;
}

const sizeIn = (g: Element | null): { w: number; h: number } => ({ w: Number(g?.getAttribute('data-w')), h: Number(g?.getAttribute('data-h')) });

afterEach(() => useDoc.setState({ page: '' }));

describe('the echo of a new element', () => {
  it.each([['of the diagram', own(), ''], ['shared by the pages of the file', paged(), 'dos']])('has the colours of its class, with the styles %s', (_, doc, page) => {
    const svg = show(doc, page);
    const node = echoed(svg, 'n');
    expect(node.innerHTML).toContain('--nf:#fde8e8;--ns:#c33c00;--nw:5');
    expect(sizeIn(node)).toEqual(nodeSize(resolveLook(own()), 'n'));
    const shape = echoed(svg, 's');
    expect(shape.getAttribute('class')).toBe('oak-shape sh-rect sh-w-n sh-wide');
    expect(shape.getAttribute('style')).toContain('--sh:#c33c00;--sh-soft:');
    expect(shape.getAttribute('style')).toContain('--sw:5;--sd:0.1 10');
    expect(shape.querySelector('[stroke-dasharray]')).not.toBeNull();
  });

  it('is still drawn, without that look, when its style was deleted', () => {
    const gone = show(own({ class: 'borrado' }));
    const looks = ['n', 's'].map((id) => echoed(gone, id).outerHTML);
    const plain = show(own({}));
    expect(looks).toEqual(['n', 's'].map((id) => echoed(plain, id).outerHTML));
    expect(looks[1]).toContain('class="oak-shape sh-rect"');
    expect(looks[1]).not.toContain('style=');
  });
});

describe('the echo of a new connection', () => {
  const pair = (type: string, list: string, edge: JsonObject): JsonObject => ({
    type,
    ...LOOK,
    styles: { edge: { order: 1, ...edge }, shape: { order: 2, ...edge } },
    [list]: [{ id: 'a', label: 'A', name: 'A' }, { id: 'b', label: 'B', name: 'B' }],
    shapes: [{ id: 's', kind: 'rect', x: 400, y: 0, width: 120, height: 60 }],
  });
  const BODIES = ['a', 'b'].map((id, i) => `<g class="oak-node" data-id="${id}" data-x="${i * 200}" data-y="0" data-w="100" data-h="50"><rect/></g>`).join('') + '<g class="oak-shape sh-rect" data-id="s" data-kind="rect" data-x="400" data-y="0" data-w="120" data-h="60"></g>';
  const joined = (doc: JsonObject, kind: string, to = 'b'): Element => {
    const { svg } = stage(doc, BODIES, kind);
    echoJoin(svg, 'a', to);
    const g = svg.querySelector(`[data-from="a"][data-to="${to}"]`);
    if (!g) throw new Error('sin conexión');
    return g;
  };
  const lineOf = (g: Element): string => g.querySelector('path:not(.oak-hit)')?.outerHTML ?? '';

  it.each([['flow', 'nodes', 'e-flow ew-wide ec em'], ['er', 'entities', 'er-line er-tone-base ew-wide ec'], ['class', 'classes', 'cls-line cls-tone ew-wide ec']])('has the look that the styles of the file give to it (%s)', (type, list, cls) => {
    const line = lineOf(joined(pair(type, list, { color: 'marca', weight: 9, opacity: 0.5 }), type));
    expect(line).toContain(`class="${cls}"`);
    expect(line).toContain('--ec:#c33c00');
    expect(line).toContain('stroke-width:9');
    expect(line).toContain('opacity="0.5"');
  });

  it('has the heads and the way of that style', () => {
    const doc = pair('flow', 'nodes', { end: 'triangle', start: 'circle', route: 'straight' });
    const g = joined(doc, 'flow');
    expect(lineOf(g)).toMatch(/marker-start:url\(#oak-echo.*marker-end:url\(#oak-echo/);
    expect(g.querySelectorAll('marker')).toHaveLength(2);
    const down = BODIES.replace('data-x="200" data-y="0"', 'data-x="200" data-y="300"');
    const ways = (more: JsonObject): number | undefined => joinRoute(stage(pair('flow', 'nodes', more), down).svg, 'a', 'b', undefined)?.length;
    expect(ways({ route: 'straight' })).toBe(2);
    expect(ways({})).toBeGreaterThan(2);
  });

  it('has the dash and the size of the head of that style, in a connection and in a free arrow', () => {
    const doc = pair('flow', 'nodes', { dash: [6, 3, 1, 3], headSize: 3 });
    const line = lineOf(joined(doc, 'flow'));
    expect(line).toContain('class="e-flow el-dashed el-own em"');
    expect(line).toContain('stroke-dasharray:6 3 1 3');
    expect(line).toMatch(/--em:url\(#oak-m-solid-\S*-h3\)/);
    const free = joined(doc, 'flow', 's');
    expect(lineOf(free)).toContain('stroke-dasharray="6 3 1 3"');
    expect(free.querySelector('marker')?.id).toMatch(/-h3$/);
    const marked = joined(pair('flow', 'nodes', { end: 'triangle', headSize: 3 }), 'flow');
    expect(marked.querySelector('marker')?.id).toMatch(/-h3$/);
    const wide = lineOf(joined(pair('flow', 'nodes', { dash: [2, 2], weight: 9 }), 'flow', 's'));
    expect(wide).toContain('stroke-linecap:butt');
  });

  it('is the usual line in a file without styles', () => {
    const plain: JsonObject = { type: 'flow', nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], edges: [] };
    expect(joined(plain, 'flow').innerHTML).toMatch(/^<path class="e-flow" d="[^"]+"><\/path><path class="oak-hit" d="[^"]+"><\/path>$/);
  });

  it('is a free arrow with the look of the free shapes', () => {
    const g = joined(pair('flow', 'nodes', { color: 'marca', weight: 9, opacity: 0.5 }), 'flow', 's');
    expect(g.getAttribute('style')).toContain('--sh:#c33c00');
    expect(lineOf(g)).toContain('stroke-width:9');
    expect(lineOf(g)).toContain('opacity="0.5"');
    expect(g.querySelectorAll('marker')).toHaveLength(1);
  });
});

describe('a new element of a page is measured with the styles of its file', () => {
  const step = { type: 'flow', shape: 'action' } as const;

  it('when it is dropped and in its ghost', () => {
    const svg = show(paged(), 'dos');
    addItemAt(step, { x: 600, y: 300 }, ROOT);
    const id = Object.keys(docNow().positions as JsonObject).at(-1) ?? '';
    const size = nodeSize(resolveLook({ ...docNow(), ...LOOK }), id);
    expect(size).toBeDefined();
    expect(sizeIn(svg.querySelector(`[data-id="${id}"]`))).toEqual(size);
    expect(newNodeSize(svg, step)).toEqual(size);
    const at = (docNow().positions as Record<string, { x: number; y: number }>)[id];
    expect(Math.abs((at?.x ?? 0) + (size?.w ?? 0) / 2 - 600)).toBeLessThanOrEqual(4);
    expect(Math.abs((at?.y ?? 0) + (size?.h ?? 0) / 2 - 300)).toBeLessThanOrEqual(4);
  });

  it('when it is a free text', () => {
    show(paged(), 'dos');
    addFreeEntry('gen-text', { x: 600, y: 300 });
    const made = (docNow().shapes as JsonObject[]).at(-1);
    const box = shapeBox(findShape(currentResolved() ?? resolveLook({}), String(made?.id)) ?? {});
    expect(Math.abs(box.x + box.w / 2 - 600)).toBeLessThanOrEqual(1);
    expect(Math.abs(box.y + box.h / 2 - 300)).toBeLessThanOrEqual(1);
  });

  it('when a "+" makes it', () => {
    const svg = show(paged(), 'dos');
    echoElement('n');
    const at = { x: 700, y: 300 };
    const ghost = nextSpot('n', 'right', at);
    expect(quickAddFrom('n', 'right', { at, label: 'Pedido' })).toBe(true);
    const id = Object.keys(docNow().positions as JsonObject).at(-1) ?? '';
    const size = nodeSize(currentResolved() ?? resolveLook({}), id);
    expect(sizeIn(svg.querySelector(`[data-id="${id}"]`))).toEqual(size);
    const pos = (docNow().positions as Record<string, { x: number; y: number }>)[id];
    expect(pos?.x).toBe(ghost?.x);
    expect(Math.abs((pos?.y ?? 0) + (size?.h ?? 0) / 2 - 300)).toBeLessThanOrEqual(1);
  });
});

describe('the outline of a turned element', () => {
  it('is measured with its class', () => {
    const diamond = (more: JsonObject): JsonObject => ({ ...own({}), nodes: [{ id: 'n', label: 'Pedido con tarjeta', kind: 'decision', rotate: 30, ...more }] });
    const outline = (doc: JsonObject): unknown => bodyOf(echoed(show(doc), 'n')).outline;
    const inner = { ...STYLES, '.grande': { order: 4, fontSize: 40 } };
    const byClass = outline({ ...diamond({ class: 'grande' }), styles: inner });
    expect(byClass).toBeDefined();
    expect(byClass).toEqual(outline(diamond({ fontSize: 40 })));
  });
});
