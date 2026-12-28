// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { DENSE_CLASS } from './css';
import { applyFocus, clearFocus } from './focus-motion';
import { MAX_MOVING, OWN_MOTION_CSS, paintOwnMotion } from './own-motion';

const edge = (i: number, attrs = ''): string => `<g class="oak-edge" data-index="${i}" data-from="a" data-to="b"${attrs}><path class="e-flow" d="M0 ${i}L9 ${i}"/><path class="oak-hit" d="M0 ${i}L9 ${i}"/></g>`;
const ARROW = '<g class="oak-shape sh-arrow" data-id="f" data-kind="arrow" data-motion="glow"><defs><marker><path d="M0 0L1 1"/></marker></defs><path class="sh-body" style="stroke:red" d="M5 5L9 9"/></g>';

function mount(body: string): SVGSVGElement {
  document.body.className = '';
  document.body.innerHTML = `<svg data-oak="flow"><g class="oak-node" data-id="a"></g><g class="oak-node" data-id="b"></g>${body}</svg>`;
  const svg = document.querySelector('svg');
  if (!svg) throw new Error('sin svg');
  return svg;
}
const layers = (svg: SVGSVGElement): Element[] => [...svg.querySelectorAll('.oak-mv > path')];

let svg: SVGSVGElement;
beforeEach(() => {
  svg = mount(edge(0) + edge(1, ' data-motion="dot" data-speed="fast"') + edge(2, ' data-motion="none"') + ARROW);
});

describe('arrows with their own motion', () => {
  it('get a moving layer over their line; the others and "none" do not', () => {
    paintOwnMotion(svg);
    expect(layers(svg).map((p) => p.getAttribute('d'))).toEqual(['M0 1L9 1', 'M5 5L9 9']);
    expect(layers(svg).every((p) => p.parentElement?.parentElement?.hasAttribute('data-motion'))).toBe(true);
    expect(layers(svg)[1]?.getAttribute('style')).toBe('stroke:red');
  });

  it('are laid once however many times the canvas is painted, and stay when the focus goes', () => {
    paintOwnMotion(svg);
    paintOwnMotion(svg);
    applyFocus(svg, { kind: 'node', ids: ['a'] });
    clearFocus(svg);
    expect(layers(svg)).toHaveLength(2);
  });

  it('show their own movement, not the dashes of the focus, when they are selected', () => {
    paintOwnMotion(svg);
    applyFocus(svg, { kind: 'node', ids: ['a'] });
    expect([...svg.querySelectorAll('.oak-march')].map((p) => p.parentElement?.getAttribute('data-index'))).toEqual(['0']);
    expect(svg.querySelectorAll('.oak-edge.oak-on')).toHaveLength(3);
  });

  it('stay still in a dense drawing and past the limit of moving lines', () => {
    document.body.classList.add(DENSE_CLASS);
    paintOwnMotion(svg);
    expect(layers(svg)).toHaveLength(0);
    const many = (n: number): SVGSVGElement => mount(Array.from({ length: n }, (_, i) => edge(i, ' data-motion="dashes"')).join(''));
    const full = many(MAX_MOVING);
    paintOwnMotion(full);
    expect(layers(full)).toHaveLength(MAX_MOVING);
    const over = many(MAX_MOVING + 1);
    paintOwnMotion(over);
    expect(layers(over)).toHaveLength(0);
  });

  it('the rules stop them when motion is reduced, by the panel or by the system', () => {
    expect(OWN_MOTION_CSS).toContain(':root.motion-reduced .oak-mv{display:none}');
    expect(OWN_MOTION_CSS).toMatch(/prefers-reduced-motion: ?reduce\)\{:root:not\(\.motion-full\) \.oak-mv\{display:none\}/);
  });
});

describe('the own animations of a file and its packets', () => {
  const STYLE = '<style>@media (prefers-reduced-motion: no-preference){.oaks-0{animation:oaks-k0 2s infinite}}</style>';

  it('play on the canvas with the choice of the panel, whatever the system says', () => {
    const drawing = mount(`${STYLE}<g class="oak-shape"><g class="oak-own oaks-0"></g></g>`);
    paintOwnMotion(drawing);
    expect(drawing.querySelector('style')?.textContent).toBe('@media all{.oaks-0{animation:oaks-k0 2s infinite}}');
  });

  it('stop when motion is reduced and in a dense drawing, and the packets hide while something is dragged', () => {
    expect(OWN_MOTION_CSS).toContain('@media (prefers-reduced-motion: reduce){:root:not(.motion-full) [class*="oaks-"]{animation:none!important}}');
    expect(OWN_MOTION_CSS).toContain(`:is(:root.motion-reduced,body.${DENSE_CLASS}) [class*="oaks-"]{animation:none!important}`);
    expect(OWN_MOTION_CSS).toContain('body.oak-drag .oak-packets{visibility:hidden}');
  });
});
