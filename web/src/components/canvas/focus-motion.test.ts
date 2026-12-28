// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { applyFocus, applyFocusFor, carryFocus, clearFocus, focusOf, syncMotionClass } from './focus-motion';
import { morphSheet, snapshotSheet } from './morph';

const node = (id: string): string => `<g class="oak-node" data-id="${id}"><rect/></g>`;
const edge = (i: number, from: string, to: string, kind = 'one'): string =>
  `<g class="oak-edge" data-index="${i}" data-from="${from}" data-to="${to}" data-kind="${kind}"><path d="M${i} 0L${i} 9"/><path class="oak-hit" d="M${i} 0L${i} 9"/></g><g class="oak-elabel" data-index="${i}"><text>x</text></g>`;

const FLOW = node('a') + node('b') + node('c') + node('d') + edge(0, 'a', 'b') + edge(1, 'b', 'c', 'both') + edge(2, 'c', 'd');

const mount = (kind: string, body: string): SVGSVGElement => {
  document.body.innerHTML = `<svg data-oak="${kind}">${body}</svg>`;
  const svg = document.querySelector('svg');
  if (!svg) throw new Error('no svg');
  return svg;
};

const on = (svg: SVGSVGElement): string[] => [...svg.querySelectorAll('.oak-on')].map((el) => el.getAttribute('data-id') ?? `${el.getAttribute('class')?.split(' ')[0]}${el.getAttribute('data-index')}`);

const identity = (): DOMMatrix => {
  const m = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, inverse: () => m, multiply: () => m };
  return m as unknown as DOMMatrix;
};

let svg: SVGSVGElement;

beforeEach(() => {
  svg = mount('flow', FLOW);
});

describe('applyFocus', () => {
  it('focuses a node, its edges, labels and far ends', () => {
    applyFocus(svg, { kind: 'node', ids: ['a'] });
    expect(on(svg).sort()).toEqual(['a', 'b', 'oak-edge0', 'oak-elabel0'].sort());
    expect(svg.classList.contains('oak-focus')).toBe(true);
    expect(svg.querySelectorAll('.oak-march')).toHaveLength(1);
  });

  it('puts the overlay last in the edge with the visible path', () => {
    applyFocus(svg, { kind: 'node', ids: ['a'] });
    const g = svg.querySelector('g.oak-edge[data-index="0"]');
    expect(g?.lastElementChild?.getAttribute('class')).toBe('oak-march');
    expect(g?.lastElementChild?.getAttribute('d')).toBe('M0 0L0 9');
  });

  it('marks two-way edges', () => {
    applyFocus(svg, { kind: 'node', ids: ['b'] });
    expect(svg.querySelector('g.oak-edge[data-index="1"]')?.classList.contains('oak-both')).toBe(true);
    expect(svg.querySelector('g.oak-edge[data-index="0"]')?.classList.contains('oak-both')).toBe(false);
  });

  it('focuses an edge, its label and its two ends', () => {
    applyFocus(svg, { kind: 'edge', index: 2 });
    expect(on(svg).sort()).toEqual(['c', 'd', 'oak-edge2', 'oak-elabel2'].sort());
    expect(svg.querySelectorAll('.oak-march')).toHaveLength(1);
  });

  it('does not stack overlays when applied twice', () => {
    applyFocus(svg, { kind: 'node', ids: ['b'] });
    applyFocus(svg, { kind: 'node', ids: ['b'] });
    expect(svg.querySelectorAll('.oak-march')).toHaveLength(2);
  });

  it('clears classes and overlays', () => {
    applyFocus(svg, { kind: 'node', ids: ['b'] });
    clearFocus(svg);
    expect(svg.querySelectorAll('.oak-on, .oak-both, .oak-march')).toHaveLength(0);
    expect(svg.classList.contains('oak-focus')).toBe(false);
  });

  it('ignores part drawings', () => {
    const chart = mount('chart', '<g class="oak-node" data-path="/series/0"><rect/></g>');
    applyFocus(chart, { kind: 'node', ids: ['/series/0'] });
    expect(chart.classList.contains('oak-focus')).toBe(false);
  });

  it('dims a lone node without edges', () => {
    applyFocus(svg, { kind: 'node', ids: ['d'] });
    expect(svg.classList.contains('oak-focus')).toBe(true);
  });

  it('survives a sheet swap when applied again', () => {
    applyFocus(svg, { kind: 'node', ids: ['a'] });
    const fresh = mount('flow', FLOW);
    expect(fresh.querySelectorAll('.oak-march')).toHaveLength(0);
    applyFocusFor(fresh, { kind: 'node', ids: ['a'] });
    expect(fresh.querySelectorAll('.oak-march')).toHaveLength(1);
  });
});

describe('carryFocus', () => {
  const drawing = (): SVGSVGElement => {
    const sheet = new DOMParser().parseFromString(`<svg data-oak="flow">${FLOW}</svg>`, 'text/html').querySelector('svg');
    if (!sheet) throw new Error('no svg');
    return sheet;
  };

  it('dims the new drawing before it is on the page', () => {
    applyFocus(svg, { kind: 'node', ids: ['a'] });
    const next = drawing();
    carryFocus(svg, next, { kind: 'node', ids: ['a'] });
    expect(next.classList.contains('oak-focus')).toBe(true);
    expect(on(next).sort()).toEqual(on(svg).sort());
  });

  it('leaves the dimming to come in slowly when nothing was dimmed', () => {
    const next = drawing();
    carryFocus(svg, next, { kind: 'node', ids: ['a'] });
    expect(next.classList.contains('oak-focus')).toBe(false);
  });
});

describe('focusOf', () => {
  it('maps node and edge selections only', () => {
    expect(focusOf({ kind: 'node', ids: ['a'] })).toEqual({ kind: 'node', ids: ['a'] });
    expect(focusOf({ kind: 'edge', index: 1 })).toEqual({ kind: 'edge', index: 1 });
    expect(focusOf({ kind: 'none' })).toBeUndefined();
    expect(focusOf({ kind: 'zone', id: 'z' })).toBeUndefined();
  });
});

describe('syncMotionClass', () => {
  it('sets motion-full, motion-reduced or none', () => {
    syncMotionClass(document, 'full');
    expect(document.documentElement.classList.contains('motion-full')).toBe(true);
    syncMotionClass(document, 'reduced');
    expect(document.documentElement.classList.contains('motion-full')).toBe(false);
    expect(document.documentElement.classList.contains('motion-reduced')).toBe(true);
    syncMotionClass(document, 'system');
    expect(document.documentElement.classList.contains('motion-reduced')).toBe(false);
  });
});

describe('morph ignores the overlay', () => {
  beforeEach(() => {
    Element.prototype.animate = () => ({ onfinish: null, oncancel: null, finished: Promise.resolve() }) as unknown as Animation;
    Object.defineProperty(SVGSVGElement.prototype, 'getScreenCTM', { configurable: true, value: identity });
  });

  it('keys edges by their visible path and ghosts without the overlay', () => {
    applyFocus(svg, { kind: 'node', ids: ['a'] });
    const before = snapshotSheet(svg);
    expect(before?.edges.has('M0 0L0 9')).toBe(true);
    expect(before?.edges.has('')).toBe(false);
    const next = mount('flow', FLOW.replace('data-id="d"', 'data-id="z"'));
    next.ownerDocument.body.appendChild(svg);
    morphSheet(before, next);
    expect(next.querySelector('.oak-ghosts .oak-march')).toBeNull();
  });
});
