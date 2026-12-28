// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCanvas } from '../../store/canvas';
import { useDoc } from '../../store/doc';
import { drawPlusHandles } from './plus-handles';
import { drawResizeGrips } from './shape-dom';

const FLOW = JSON.stringify({
  type: 'flow',
  nodes: [{ id: 'n', kind: 'decision', label: '¿Listo?' }],
  edges: [],
});

interface Anchor {
  side: string | null | undefined;
  at: [number, number];
  offset: [number, number];
}

function mount(bodyMarkup: string, box = { x: 100, y: 50, w: 90, h: 46 }): SVGSVGElement {
  document.body.innerHTML =
    `<svg data-oak="flow"><g class="oak-node" data-id="n" data-x="${box.x}" data-y="${box.y}" data-w="${box.w}" data-h="${box.h}">${bodyMarkup}</g><g id="layer"></g></svg>`;
  const svg = document.querySelector('svg');
  const layer = document.querySelector('#layer');
  if (!(svg instanceof SVGSVGElement) || !(layer instanceof SVGGElement)) throw new Error('sin svg');
  Object.defineProperty(svg, 'getScreenCTM', { value: () => ({ a: 1, b: 0 }) });
  drawPlusHandles(svg, layer, { kind: 'node', ids: ['n'] });
  return svg;
}

const pair = (transform: string | null): [number, number] => {
  const m = /translate\((-?[\d.]+) (-?[\d.]+)\)/.exec(transform ?? '');
  if (!m) throw new Error(`transform inesperado: ${transform}`);
  return [Number(m[1]), Number(m[2])];
};

function anchors(svg: SVGSVGElement): Anchor[] {
  return [...svg.querySelectorAll<SVGGElement>('.qadd')].map((button) => {
    const inner = button.querySelector<SVGGElement>('.qadd-k > g');
    return {
      side: button.getAttribute('data-side'),
      at: pair(button.getAttribute('transform')),
      offset: pair(inner?.getAttribute('transform') ?? null),
    };
  });
}

beforeAll(() => {
  if (typeof CSS === 'undefined') vi.stubGlobal('CSS', { escape: (s: string) => s });
});

beforeEach(() => {
  useDoc.setState({ file: 'flow.json', text: FLOW, saved: FLOW, autosave: false });
  useCanvas.setState({ nodeBoxes: { n: { x: 100, y: 50, w: 90, h: 46 } }, groupBoxes: {} });
});

afterEach(() => {
  document.body.innerHTML = '';
  useDoc.setState({ file: undefined, text: '' });
  useCanvas.setState({ nodeBoxes: {}, groupBoxes: {} });
});

interface GripBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

const gripBoxes = (layer: Element, u: number): GripBox[] =>
  [...layer.querySelectorAll<SVGElement>('.rsz')].map((el) => {
    if (el.localName === 'circle') {
      const r = Number(el.getAttribute('r'));
      return { x: Number(el.getAttribute('cx')) - r, y: Number(el.getAttribute('cy')) - r, w: r * 2, h: r * 2 };
    }
    return {
      x: Number(el.getAttribute('x')),
      y: Number(el.getAttribute('y')),
      w: Number(el.getAttribute('width')),
      h: Number(el.getAttribute('height')),
    };
  }).map((b) => ({ x: b.x / u, y: b.y / u, w: b.w / u, h: b.h / u }));

const circleHitsBox = (cx: number, cy: number, r: number, b: GripBox): boolean => {
  const nx = Math.max(b.x, Math.min(cx, b.x + b.w));
  const ny = Math.max(b.y, Math.min(cy, b.y + b.h));
  return Math.hypot(cx - nx, cy - ny) < r;
};

describe('drawPlusHandles', () => {
  it.each([
    ['diamond', 'M145 50L190 73L145 96L100 73Z'],
    ['cylinder', 'M100 57.667A45 7.667 0 0 1 190 57.667V88.333A45 7.667 0 0 1 100 88.333Z'],
  ])('anchors the + buttons on the data box edge midpoints of a %s, offset outward', (_shape, d) => {
    const svg = mount(`<path data-body d="${d}"/>`);
    expect(anchors(svg)).toEqual([
      { side: 'top', at: [145, 50], offset: [0, -24] },
      { side: 'right', at: [190, 73], offset: [24, 0] },
      { side: 'bottom', at: [145, 96], offset: [0, 24] },
      { side: 'left', at: [100, 73], offset: [-24, 0] },
    ]);
  });

  it.each([1, 0.5])('keeps every + clear of every resize grip at zoom %s', (zoom) => {
    const box = { x: 100, y: 50, w: 160, h: 80 };
    document.body.innerHTML =
      `<svg data-oak="flow"><g class="oak-node" data-id="n" data-x="${box.x}" data-y="${box.y}" data-w="${box.w}" data-h="${box.h}"><path data-body d="M180 50L260 90L180 130L100 90Z"/></g><g id="layer"></g></svg>`;
    const svg = document.querySelector('svg');
    const layer = document.querySelector('#layer');
    if (!(svg instanceof SVGSVGElement) || !(layer instanceof SVGGElement)) throw new Error('sin svg');
    Object.defineProperty(svg, 'getScreenCTM', { value: () => ({ a: zoom, b: 0 }) });
    const u = 1 / zoom;
    drawResizeGrips(layer, { attr: 'data-id', value: 'n' }, box, u);
    drawPlusHandles(svg, layer, { kind: 'node', ids: ['n'] });
    const grips = gripBoxes(layer, u);
    expect(grips).toHaveLength(8);
    const pluses = anchors(svg).map((a) => ({
      cx: a.at[0] / u + a.offset[0],
      cy: a.at[1] / u + a.offset[1],
    }));
    for (const plus of pluses) for (const grip of grips) expect(circleHitsBox(plus.cx, plus.cy, 12, grip)).toBe(false);
  });

  it('leaves out for a finger the + that lies over another box; a mouse has it, faded', () => {
    const near = '</g><g class="oak-node" data-id="m" data-x="200" data-y="50" data-w="90" data-h="46"><rect/>';
    useDoc.setState({ text: FLOW.replace('],"edges"', ',{"id":"m"}],"edges"') });
    useCanvas.setState({ nodeBoxes: { n: { x: 100, y: 50, w: 90, h: 46 }, m: { x: 200, y: 50, w: 90, h: 46 } } });
    expect(mount(`<rect/>${near}`).querySelector('.qadd[data-side="right"]')?.getAttribute('opacity')).toBe('0.45');
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    expect(anchors(mount(`<rect/>${near}`)).map(({ side }) => side)).toEqual(['top', 'bottom', 'left']);
    vi.stubGlobal('matchMedia', undefined);
  });
});
