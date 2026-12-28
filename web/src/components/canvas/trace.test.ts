// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { drawSelection, layer } from './overlay';
import { turnable } from './trace';

const node = (inner: string): string => `<g class="oak-node" data-id="n" data-x="10" data-y="20" data-w="100" data-h="40">${inner}</g>`;

function noMatrix(svg: SVGSVGElement): SVGSVGElement {
  Object.defineProperty(svg, 'getScreenCTM', { value: () => null });
  return svg;
}

function draw(inner: string): SVGSVGElement {
  document.body.innerHTML = `<svg data-oak="architecture">${node(inner)}</svg>`;
  const svg = document.querySelector('svg');
  if (!(svg instanceof SVGSVGElement)) throw new Error('sin svg');
  return noMatrix(svg);
}

function stubBBox(el: Element, x: number, y: number, width: number, height: number): void {
  Object.defineProperty(el, 'getBBox', { value: () => ({ x, y, width, height }) });
}

const selected = (svg: SVGSVGElement): Element[] => [...layer(svg, 'sel').children];

describe('what turns in a group', () => {
  const tags = (inner: string): string[] => turnable(draw(inner).querySelector('.oak-node') as Element).map((el) => `${el.tagName}.${el.getAttribute('class') ?? ''}`);
  const cast = '<g class="oak-cast"><rect class="oak-cast-room"/><rect class="copy"/></g>';

  it('is the turned layer and the body that casts the shadow, but not the room of the shadow', () => {
    expect(tags(`<g class="oak-shadow-soft">${cast}<g class="oak-rot"><rect/></g></g>`)).toEqual(['g.oak-rot', 'rect.copy']);
    expect(tags(`<g class="oak-shadow-soft">${cast}<rect class="n"/><text class="t"/></g>`)).toEqual(['rect.n', 'text.t', 'rect.copy']);
    expect(tags('<rect class="n"/>')).toEqual(['g.oak-node']);
  });

  it('is the same inside the layer of a faded element', () => {
    const faded = (inner: string): string[] => tags(`<title>T</title><g class="oak-own" opacity="0.5">${inner}</g>`);
    expect(faded(`<g class="oak-shadow-soft">${cast}<g class="oak-rot"><rect/></g></g>`)).toEqual(['g.oak-rot', 'rect.copy']);
    expect(faded(`<g class="oak-shadow-soft">${cast}<rect class="n"/></g>`)).toEqual(['rect.n', 'rect.copy']);
    expect(faded('<g class="oak-rot"><rect/></g>')).toEqual(['g.oak-rot']);
    expect(faded('<rect class="n"/>')).toEqual(['g.oak-node']);
  });
});

beforeAll(() => {
  if (typeof CSS === 'undefined') vi.stubGlobal('CSS', { escape: (s: string) => s });
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('traceOutline', () => {
  it('clones a rounded rect body with no padding', () => {
    const svg = draw('<rect x="10" y="20" width="100" height="40" rx="9" ry="9" fill="red" stroke="blue"/><text x="20" y="40">A</text>');
    drawSelection(svg, { kind: 'node', ids: ['n'] });
    const [sel] = selected(svg);
    expect(sel?.localName).toBe('rect');
    expect(['x', 'y', 'width', 'height', 'rx', 'class', 'fill'].map((k) => sel?.getAttribute(k))).toEqual(['10', '20', '100', '40', '9', 'sel', null]);
  });

  it('clones polygon points and path d when their bounding box matches the data box', () => {
    const svg = draw('<polygon points="60,20 110,40 60,60 10,40"/>');
    const poly = svg.querySelector('polygon');
    if (poly) stubBBox(poly, 10, 20, 100, 40);
    drawSelection(svg, { kind: 'node', ids: ['n'] });
    expect(selected(svg)[0]?.getAttribute('points')).toBe('60,20 110,40 60,60 10,40');

    const svg2 = draw('<path d="M10 20H110V60H10Z"/>');
    const path = svg2.querySelector('path');
    if (path) stubBBox(path, 10, 20, 100, 40);
    drawSelection(svg2, { kind: 'node', ids: ['n'] });
    expect(selected(svg2)[0]?.getAttribute('d')).toBe('M10 20H110V60H10Z');
  });

  it('keeps the transforms between the body and the svg root', () => {
    const svg = draw('<g transform="translate(5 6)"><rect transform="scale(1)" x="10" y="20" width="100" height="40"/></g>');
    drawSelection(svg, { kind: 'node', ids: ['n'] });
    expect(selected(svg)[0]?.getAttribute('transform')).toBe('translate(5 6) scale(1)');
  });

  it('picks the largest matching shape and ignores smaller ones', () => {
    const svg = draw('<rect x="10" y="20" width="100" height="40" rx="2"/><circle cx="20" cy="30" r="4"/>');
    drawSelection(svg, { kind: 'node', ids: ['n'] });
    expect(selected(svg)[0]?.getAttribute('rx')).toBe('2');
  });

  it('falls back to the exact box with the closest rect radius', () => {
    const svg = draw('<rect x="14" y="24" width="60" height="20" rx="7"/><text x="20" y="40">A</text>');
    drawSelection(svg, { kind: 'node', ids: ['n'] });
    const [sel] = selected(svg);
    expect(['x', 'y', 'width', 'height', 'rx', 'class'].map((k) => sel?.getAttribute(k))).toEqual(['10', '20', '100', '40', '7', 'sel']);
  });

  it('falls back to the exact box when the node has no shapes at all', () => {
    const svg = draw('<text>A</text>');
    drawSelection(svg, { kind: 'node', ids: ['n'] });
    expect(['x', 'width'].map((k) => selected(svg)[0]?.getAttribute(k))).toEqual(['10', '100']);
  });

  it('uses the data-body marker without measuring geometry, over a matching rect', () => {
    const svg = draw(
      '<rect x="10" y="20" width="100" height="40" rx="4"/><path data-body d="M60 20L110 40L60 60L10 40Z"/>',
    );
    drawSelection(svg, { kind: 'node', ids: ['n'] });
    const [sel] = selected(svg);
    expect(sel?.localName).toBe('path');
    expect(sel?.getAttribute('d')).toBe('M60 20L110 40L60 60L10 40Z');
    expect(sel?.getAttribute('class')).toBe('sel');
  });

  it('clones a hidden oak-body path visible with only d, transform and the overlay class', () => {
    const svg = draw(
      '<g transform="translate(5 6)"><path class="oak-body" data-body d="M60 20L110 40L60 60L10 40Z" fill="none" stroke="none" data-extra="no"/></g>',
    );
    drawSelection(svg, { kind: 'node', ids: ['n'] });
    const [sel] = selected(svg);
    expect(sel?.localName).toBe('path');
    expect(sel?.getAttribute('d')).toBe('M60 20L110 40L60 60L10 40Z');
    expect(sel?.getAttribute('transform')).toBe('translate(5 6)');
    expect(sel?.getAttribute('class')).toBe('sel');
    expect(sel?.hasAttribute('fill') || sel?.hasAttribute('stroke') || sel?.hasAttribute('data-extra')).toBe(false);
  });

  it('ignores a data-body marker inside defs and keeps the geometry heuristic', () => {
    const svg = draw('<defs><path data-body d="M0 0H1V1Z"/></defs><rect x="10" y="20" width="100" height="40" rx="2"/>');
    drawSelection(svg, { kind: 'node', ids: ['n'] });
    expect([selected(svg)[0]?.localName, selected(svg)[0]?.getAttribute('rx')]).toEqual(['rect', '2']);
  });

  it('draws zones with the box class on their own border', () => {
    document.body.innerHTML = '<svg data-oak="architecture"><g class="oak-zone" data-id="z" data-x="0" data-y="0" data-w="200" data-h="100"><rect width="200" height="100" rx="12"/></g></svg>';
    const svg = document.querySelector('svg');
    if (!(svg instanceof SVGSVGElement)) throw new Error('sin svg');
    noMatrix(svg);
    drawSelection(svg, { kind: 'zone', id: 'z' });
    expect([selected(svg)[0]?.getAttribute('class'), selected(svg)[0]?.getAttribute('rx')]).toEqual(['sel box', '12']);
  });

  it('falls back to the rounded box for an unmarked zone whose shapes do not match its box', () => {
    document.body.innerHTML =
      '<svg data-oak="architecture"><g class="oak-zone" data-id="z" data-x="0" data-y="0" data-w="200" data-h="100"><rect x="5" y="5" width="40" height="20" rx="7"/></g></svg>';
    const svg = document.querySelector('svg');
    if (!(svg instanceof SVGSVGElement)) throw new Error('sin svg');
    noMatrix(svg);
    drawSelection(svg, { kind: 'zone', id: 'z' });
    const [sel] = selected(svg);
    expect(['tag', 'x', 'y', 'width', 'height', 'rx', 'class'].map((k) => (k === 'tag' ? sel?.localName : sel?.getAttribute(k)))).toEqual([
      'rect',
      '0',
      '0',
      '200',
      '100',
      '7',
      'sel box',
    ]);
  });
});
