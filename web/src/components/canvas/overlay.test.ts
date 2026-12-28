// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { drawHandles, drawSelection, layer } from './overlay';
import { drawResizeGrips } from './shape-dom';

function mount(body: string): SVGSVGElement {
  document.body.innerHTML = `<svg data-oak="architecture">${body}</svg>`;
  const svg = document.querySelector('svg');
  if (!(svg instanceof SVGSVGElement)) throw new Error('sin svg');
  Object.defineProperty(svg, 'getScreenCTM', { value: () => null });
  return svg;
}

const selected = (svg: SVGSVGElement): Element[] => [...layer(svg, 'sel').children];

beforeAll(() => {
  if (typeof CSS === 'undefined') vi.stubGlobal('CSS', { escape: (s: string) => s });
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('drawSelection', () => {
  it('outlines a node exactly on its marked body, not on a rectangle', () => {
    const svg = mount(
      '<g class="oak-node" data-id="n" data-x="10" data-y="20" data-w="100" data-h="40"><rect x="10" y="20" width="100" height="40" rx="8"/><path data-body class="dec" d="M60 20L110 40L60 60L10 40Z"/><text x="60" y="43">¿Sí?</text></g>',
    );
    drawSelection(svg, { kind: 'node', ids: ['n'] });
    const els = selected(svg);
    expect(els).toHaveLength(1);
    expect(els[0]?.localName).toBe('path');
    expect(els[0]?.getAttribute('d')).toBe('M60 20L110 40L60 60L10 40Z');
    expect(els[0]?.getAttribute('class')).toBe('sel');
  });

  it('outlines a composite node from its hidden oak-body silhouette as a visible path', () => {
    const svg = mount(
      '<g class="oak-node" data-id="n" data-x="0" data-y="0" data-w="120" data-h="66"><path class="oak-body" data-body d="M0 12H114V66H0ZM6 6H120V60H6ZM12 0H126V54H12Z"/></g>',
    );
    drawSelection(svg, { kind: 'node', ids: ['n'] });
    const els = selected(svg);
    expect(els).toHaveLength(1);
    expect(els[0]?.localName).toBe('path');
    expect(els[0]?.getAttribute('class')).toBe('sel');
    expect(els[0]?.classList.contains('oak-body')).toBe(false);
    expect(els[0]?.getAttribute('d')).toBe('M0 12H114V66H0ZM6 6H120V60H6ZM12 0H126V54H12Z');
  });

  it('keeps the sel box class for zones', () => {
    const svg = mount(
      '<g class="oak-zone" data-id="z" data-x="0" data-y="0" data-w="200" data-h="100"><rect x="0" y="0" width="200" height="100" rx="12"/></g>',
    );
    drawSelection(svg, { kind: 'zone', id: 'z' });
    const els = selected(svg);
    expect(els).toHaveLength(1);
    expect(els[0]?.localName).toBe('rect');
    expect(els[0]?.getAttribute('class')).toBe('sel box');
    expect(els[0]?.getAttribute('rx')).toBe('12');
  });

  it('anchors edge-creation handles on the data box midpoints without padding', () => {
    const svg = mount(
      '<g class="oak-node" data-id="n" data-x="10" data-y="20" data-w="100" data-h="40"><path data-body d="M60 20L110 40L60 60L10 40Z"/></g>',
    );
    drawHandles(svg, 'n');
    expect([...layer(svg, 'handles').querySelectorAll('circle.hdl')].map((c) => [c.getAttribute('cx'), c.getAttribute('cy')])).toEqual([
      ['60', '20'],
      ['110', '40'],
      ['60', '60'],
      ['10', '40'],
    ]);
  });

  it('does not draw edge-creation handles over the grips of the selected node, but keeps them for hovered nodes', () => {
    const svg = mount(
      '<g class="oak-node" data-id="n" data-x="10" data-y="20" data-w="100" data-h="40"><path data-body d="M60 20L110 40L60 60L10 40Z"/></g>' +
        '<g class="oak-node" data-id="m" data-x="200" data-y="20" data-w="100" data-h="40"><path data-body d="M250 20L300 40L250 60L200 40Z"/></g>',
    );
    drawResizeGrips(layer(svg, 'sel'), { attr: 'data-id', value: 'n' }, { x: 10, y: 20, w: 100, h: 40 }, 1);
    drawHandles(svg, 'n');
    expect(layer(svg, 'handles').querySelectorAll('.hdl')).toHaveLength(0);
    drawHandles(svg, 'm');
    expect(layer(svg, 'handles').querySelectorAll('.hdl')).toHaveLength(4);
  });
});
