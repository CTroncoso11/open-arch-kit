// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { boxesFromSvg } from 'oak-format/engine/render/boxes.js';
import {
  boxAt,
  boxOf,
  closestIn,
  containerAt,
  groupClassFor,
  groupOf,
  groups,
  hasBBox,
  idOf,
  inBox,
  outline,
  partSvgKind,
  readBoxes,
  sameContainer,
  svgKind,
  svgUnit,
  toSvgPoint,
  visualSvg,
} from './dom';

const box = (cls: string, id: string, x: number, y: number, w: number, h: number): string =>
  `<g class="${cls}" data-id="${id}" data-x="${x}" data-y="${y}" data-w="${w}" data-h="${h}"><rect/></g>`;

function draw(kind: string, body: string): SVGSVGElement {
  document.body.innerHTML = `<svg data-oak="${kind}">${body}</svg>`;
  const svg = document.querySelector('svg');
  if (!(svg instanceof SVGSVGElement)) throw new Error('sin svg');
  return svg;
}

beforeAll(() => {
  if (typeof CSS === 'undefined') vi.stubGlobal('CSS', { escape: (s: string) => s });
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('dom helpers', () => {
  it('reads ids and boxes from data attributes', () => {
    const svg = draw('er', box('oak-node', 'a', 10, 20, 30, 40) + box('oak-node', 'b', 100, 0, 10, 10));
    const a = groupOf(svg, 'oak-node', 'a');
    expect(a && idOf(a)).toBe('a');
    expect(a && boxOf(a)).toEqual({ x: 10, y: 20, w: 30, h: 40 });
    expect(groups(svg, 'oak-node').map(idOf)).toEqual(['a', 'b']);
    expect(readBoxes(svg).nodes).toEqual({ a: { x: 10, y: 20, w: 30, h: 40 }, b: { x: 100, y: 0, w: 10, h: 10 } });
    expect(readBoxes(undefined)).toEqual({ nodes: {}, groups: {} });
    expect(closestIn(a?.firstElementChild ?? null, 'g.oak-node')).toBe(a);
    expect(closestIn(null, 'g')).toBeNull();
  });

  it('part groups are keyed by their JSON path, even when they also carry an id', () => {
    const part = (path: string, id: string): string => `<g class="oak-node" data-id="${id}" data-path="${path}" data-x="0" data-y="0" data-w="5" data-h="5"></g>`;
    const svg = draw('mindmap', part('root', '0') + part('root.children.0', '0.0'));
    expect(groups(svg, 'oak-node').map(idOf)).toEqual(['root', 'root.children.0']);
    expect(groupOf(svg, 'oak-node', 'root.children.0')?.getAttribute('data-id')).toBe('0.0');
    expect(groupOf(svg, 'oak-node', '0.0')).toBeNull();
    expect(Object.keys(readBoxes(svg).nodes)).toEqual(['root', 'root.children.0']);
  });

  it('inBox and boxAt pick the smallest group containing the point', () => {
    expect(inBox({ x: 5, y: 5 }, { x: 0, y: 0, w: 5, h: 5 })).toBe(true);
    expect(inBox({ x: 6, y: 5 }, { x: 0, y: 0, w: 5, h: 5 })).toBe(false);
    const svg = draw('state', box('oak-zone', 'outer', 0, 0, 400, 400) + box('oak-zone', 'inner', 50, 50, 100, 100));
    expect(boxAt(svg, 'oak-zone', { x: 60, y: 60 })).toBe('inner');
    expect(boxAt(svg, 'oak-zone', { x: 300, y: 300 })).toBe('outer');
    expect(boxAt(svg, 'oak-zone', { x: 900, y: 900 })).toBeUndefined();
  });

  it('graph and part drawings are editable, and each kind has its own container rule', () => {
    expect(visualSvg(draw('pie', '').ownerDocument)).toBeUndefined();
    for (const kind of ['flow', 'architecture', 'er', 'class', 'state', 'sequence', 'mindmap', 'gantt', 'gitgraph', 'chart', 'wireframe']) {
      expect(visualSvg(draw(kind, '').ownerDocument)).toBeDefined();
    }
    expect(partSvgKind(draw('gantt', ''))).toBe('gantt');
    expect(partSvgKind(draw('flow', ''))).toBeUndefined();
    expect(svgKind(draw('mindmap', ''))).toBe('architecture');
    expect(groupClassFor(draw('flow', ''))).toBe('oak-lane');
    expect(groupClassFor(draw('state', ''))).toBe('oak-zone');
    expect(groupClassFor(draw('er', ''))).toBeUndefined();
    expect(groupClassFor(draw('class', ''))).toBe('oak-zone');

    const zone = box('oak-zone', 'z', 0, 0, 100, 100);
    expect(containerAt(draw('er', zone), { x: 10, y: 10 }, true)).toEqual({ kind: 'root' });
    expect(containerAt(draw('class', zone), { x: 10, y: 10 }, true)).toEqual({ kind: 'zone', id: 'z' });
    expect(containerAt(draw('class', zone), { x: 500, y: 10 }, true)).toEqual({ kind: 'root' });
    expect(containerAt(draw('state', zone), { x: 10, y: 10 }, true)).toEqual({ kind: 'zone', id: 'z' });
    expect(containerAt(draw('architecture', zone), { x: 500, y: 10 }, true)).toEqual({ kind: 'root' });
    const lanes = box('oak-lane', 'l1', 0, 0, 100, 50) + box('oak-lane', 'l2', 0, 60, 100, 50);
    expect(containerAt(draw('flow', lanes), { x: 10, y: 70 }, false)).toEqual({ kind: 'lane', id: 'l2' });
    expect(containerAt(draw('flow', lanes), { x: 10, y: 400 }, true)).toEqual({ kind: 'lane', id: 'l2' });
    expect(containerAt(draw('flow', lanes), { x: 10, y: 400 }, false)).toEqual({ kind: 'root' });
  });

  it('sameContainer compares kind and id', () => {
    expect(sameContainer({ kind: 'root' }, { kind: 'root' })).toBe(true);
    expect(sameContainer({ kind: 'zone', id: 'a' }, { kind: 'zone', id: 'a' })).toBe(true);
    expect(sameContainer({ kind: 'zone', id: 'a' }, { kind: 'lane', id: 'a' })).toBe(false);
    expect(sameContainer({ kind: 'zone', id: 'a' }, { kind: 'root' })).toBe(false);
  });

  it('without a screen matrix, points are unknown and one unit is one pixel', () => {
    const svg = draw('er', '');
    Object.defineProperty(svg, 'getScreenCTM', { value: () => null });
    expect(toSvgPoint(svg, 10, 10)).toBeUndefined();
    expect(svgUnit(svg)).toBe(1);
  });

  it('hasBBox is true only for what can say its size', () => {
    const svg = draw('er', '<g/>');
    const g = svg.querySelector('g')!;
    expect(hasBBox(g)).toBe(false);
    Object.defineProperty(g, 'getBBox', { value: () => ({ x: 0, y: 0, width: 1, height: 1 }) });
    expect(hasBBox(g)).toBe(true);
  });

  it('outline draws a padded rect', () => {
    const svg = draw('er', '');
    const r = outline(svg, { x: 10, y: 10, w: 20, h: 20 }, 2, 'sel');
    expect([r.getAttribute('x'), r.getAttribute('width'), r.getAttribute('class')]).toEqual(['8', '24', 'sel']);
  });
});

describe('boxesFromSvg parity with readBoxes', () => {
  it('decodes escaped ids and reads zones before lanes', () => {
    const svg = `<svg><g class="oak-node sel" data-id="a&amp;&quot;b" data-x="1" data-y="2" data-w="3" data-h="4"/><g class="oak-zone" data-id="z" data-x="0" data-y="0" data-w="9" data-h="9"/><g class="oak-lane" data-id="l" data-x="5" data-y="5" data-w="1" data-h="1"/><g class="oak-node"/></svg>`;
    document.body.innerHTML = svg;
    const drawn = document.querySelector('svg');
    expect(boxesFromSvg(svg)).toEqual(readBoxes(drawn instanceof SVGSVGElement ? drawn : undefined));
    expect(Object.keys(boxesFromSvg(svg).groups)).toEqual(['z', 'l']);
  });
});
