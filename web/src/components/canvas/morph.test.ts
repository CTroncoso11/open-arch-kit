// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { morphSheet, snapshotSheet } from './morph';

interface Call {
  target: Element;
  frames: Keyframe[];
}

let calls: Call[] = [];

const sheet = (body: string): SVGSVGElement => {
  const host = document.createElement('div');
  host.innerHTML = `<svg data-oak="flow">${body}</svg>`;
  document.body.appendChild(host);
  const svg = host.querySelector('svg');
  if (!svg) throw new Error('no svg');
  return svg;
};

const node = (id: string, x: number): string => `<g class="oak-node" data-id="${id}" data-x="${x}" data-y="0" data-w="40" data-h="20"><rect/></g>`;
const edge = (index: number, d: string): string => `<g class="oak-edge" data-index="${index}"><path class="e-flow" d="${d}"/><path class="oak-hit" d="${d}"/></g>`;

const identity = (): DOMMatrix => {
  const m = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, inverse: () => m, multiply: () => m };
  return m as unknown as DOMMatrix;
};

const fakeAnimation = (): Animation => ({ onfinish: null, oncancel: null, finished: Promise.resolve() }) as unknown as Animation;

beforeEach(() => {
  calls = [];
  Element.prototype.animate = function (this: Element, frames: Keyframe[] | PropertyIndexedKeyframes | null) {
    calls.push({ target: this, frames: Array.isArray(frames) ? frames : [] });
    return fakeAnimation();
  };
  Element.prototype.getBoundingClientRect = function (this: Element) {
    const x = Number(this.getAttribute('data-x') ?? 0);
    return { x, y: 0, width: 40, height: 20, top: 0, left: x, right: x + 40, bottom: 20, toJSON: () => ({}) };
  };
  Object.defineProperty(SVGSVGElement.prototype, 'getScreenCTM', { configurable: true, value: identity });
});

afterEach(() => {
  document.body.innerHTML = '';
  document.documentElement.className = '';
});

const on = (svg: SVGSVGElement, selector: string): Call[] => calls.filter((c) => c.target === svg.querySelector(selector) || c.target.parentElement === svg.querySelector(selector));

describe('morphSheet', () => {
  it('glides kept nodes, grows new ones, fades removed ones and draws new edges', async () => {
    const before = snapshotSheet(sheet(node('a', 0) + node('b', 100) + node('gone', 200) + edge(0, 'M0 0L100 0')));
    const after = sheet(node('a', 0) + node('b', 160) + node('n', 300) + edge(0, 'M0 0L100 0') + edge(1, 'M160 0L300 0'));
    morphSheet(before, after);

    expect(on(after, '[data-id="a"]')).toHaveLength(0);
    expect(on(after, '[data-id="b"]')[0]?.frames[0]).toEqual({ transform: 'translate(-60px,0px)' });
    expect(on(after, '[data-id="n"]')[0]?.frames[0]).toMatchObject({ opacity: 0 });
    expect(calls.some((c) => c.target.closest('[data-index="1"]') && c.target.getAttribute('pathLength') === '1')).toBe(true);

    const ghosts = after.querySelector('.oak-ghosts');
    expect(ghosts?.querySelectorAll('[data-id], [data-index], .oak-hit')).toHaveLength(0);
    expect(ghosts?.children).toHaveLength(1);
    expect(ghosts?.getAttribute('transform')).toBe('matrix(1,0,0,1,0,0)');
    await Promise.resolve();
    await Promise.resolve();
    expect(after.querySelector('.oak-ghosts')).toBeNull();
  });

  it('a removed node fades with its gradient, its shadow and its icon, and nothing that is not its own', () => {
    const defs = (...ids: string[]): string => `<defs>${ids.map((id) => `<linearGradient id="${id}"/>`).join('')}</defs>`;
    const painted = node('gone', 200).replace('<rect/>', '<rect style="--nf:url(#g);filter:url(&quot;#s&quot;)" fill="url(#kept)"/><use href="#i-db"/>');
    const before = snapshotSheet(sheet(defs('g', 's', 'kept', 'i-db', 'other') + node('a', 0) + painted));
    const after = sheet(defs('kept') + node('a', 0));
    morphSheet(before, after);
    expect([...after.querySelectorAll('.oak-ghosts [id]')].map((el) => el.id).sort()).toEqual(['g', 'i-db', 's']);
  });

  it('a node turned in place does not glide, although the room it takes changes', () => {
    Element.prototype.getBoundingClientRect = function (this: Element) {
      const [x, w] = this.hasAttribute('data-rotate') ? [10, 20] : [0, 40];
      return { x, y: 0, width: w, height: 20, top: 0, left: x, right: x + w, bottom: 20, toJSON: () => ({}) };
    };
    const before = snapshotSheet(sheet(node('a', 0)));
    const after = sheet(node('a', 0).replace('data-x', 'data-rotate="90" data-x'));
    morphSheet(before, after);
    expect(calls).toHaveLength(0);
  });

  it('moves the legend with the drawing', () => {
    const page = (legendX: number, body: string): SVGSVGElement => {
      const host = document.createElement('div');
      host.className = 'oak-sheet';
      host.innerHTML = `<header class="page-header" data-x="0">T</header><svg data-oak="flow">${body}</svg><div class="legend" data-x="${legendX}">L</div>`;
      document.body.appendChild(host);
      const svg = host.querySelector('svg');
      if (!svg) throw new Error('no svg');
      return svg;
    };
    const before = snapshotSheet(page(0, node('a', 0)));
    const after = page(30, node('a', 50));
    morphSheet(before, after);
    const legend = calls.find((c) => c.target.classList.contains('legend'));
    expect(legend?.frames[0]).toMatchObject({ transform: 'translate(-30px,0px)' });
    expect(calls.some((c) => c.target.classList.contains('page-header'))).toBe(false);
  });

  it('with reduced motion only fades: nothing moves or scales', () => {
    document.documentElement.classList.add('motion-reduced');
    const before = snapshotSheet(sheet(node('a', 0) + node('b', 100)));
    const after = sheet(node('a', 50) + node('b', 100) + node('n', 300));
    morphSheet(before, after);
    expect(calls.every((c) => c.frames.every((f) => f.transform === undefined))).toBe(true);
    expect(on(after, '[data-id="n"]')).toHaveLength(1);
  });

  it('jumps when the redraw is a new drawing, not an edit', () => {
    const before = snapshotSheet(sheet(node('a', 0)));
    const after = sheet(Array.from({ length: 200 }, (_, i) => node(`n${i}`, i)).join(''));
    morphSheet(before, after);
    expect(calls).toHaveLength(0);
  });

  it('measures no more boxes once it is known to be a new drawing', () => {
    const many = (dx: number): string => Array.from({ length: 1000 }, (_, i) => node(`n${i}`, i * 50 + dx)).join('');
    const before = snapshotSheet(sheet(many(0)));
    const after = sheet(many(90));
    const measure = Element.prototype.getBoundingClientRect;
    let measured = 0;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      measured++;
      return measure.call(this);
    };
    morphSheet(before, after);
    expect(calls).toHaveLength(0);
    expect(measured).toBeLessThan(200);
  });

  it('still resizes the page when the redraw exceeds the per-element morph cap', () => {
    const page = (width: number, body: string): SVGSVGElement => {
      const host = document.createElement('div');
      host.className = 'oak-sheet';
      Object.defineProperty(host, 'offsetWidth', { configurable: true, get: () => width });
      Object.defineProperty(host, 'offsetHeight', { configurable: true, get: () => 80 });
      host.innerHTML = `<svg data-oak="flow">${body}</svg>`;
      document.body.appendChild(host);
      const svg = host.querySelector('svg');
      if (!svg) throw new Error('no svg');
      return svg;
    };
    const before = snapshotSheet(page(100, node('a', 0)));
    const after = page(200, Array.from({ length: 200 }, (_, i) => node(`n${i}`, i)).join(''));
    morphSheet(before, after);
    expect(document.querySelector('.oak-paper')).not.toBeNull();
    expect(calls.some((c) => c.target.classList.contains('oak-paper'))).toBe(true);
  });
});
