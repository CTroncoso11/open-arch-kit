// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SVGNS } from '../dom';
import { mountScene, PLAYED_CLASS } from './scene-stage';

const ANIMATED = `<svg xmlns="${SVGNS}" viewBox="-20 0 140 50" width="140" height="50"><style>g{animation:oakm-n0 1s}</style><g class="oak-node" data-id="a"/></svg>`;

function canvas(): SVGSVGElement {
  document.body.innerHTML = `<div class="oak-sheet"><svg data-oak="flow" viewBox="0 0 100 50"><g class="oak-node" data-id="a"/><g class="oak-ov"/></svg></div>`;
  const svg = document.querySelector('svg');
  if (!svg) throw new Error('no svg');
  Object.defineProperty(svg, 'clientWidth', { value: 200 });
  svg.getBoundingClientRect = () => new DOMRect(60, 30, 100, 25);
  (svg.parentElement as HTMLElement).getBoundingClientRect = () => new DOMRect(50, 20, 120, 50);
  return svg;
}

const fakeAnimation = () => ({ currentTime: 0, pause: vi.fn() });

describe('the stage of the scene', () => {
  const before = Object.getOwnPropertyDescriptor(ShadowRoot.prototype, 'getAnimations');
  afterEach(() => {
    if (before) Object.defineProperty(ShadowRoot.prototype, 'getAnimations', before);
    else Reflect.deleteProperty(ShadowRoot.prototype, 'getAnimations');
  });

  it('covers the drawing with the animated one, unit over unit, and moves all its animations', () => {
    const animations = [fakeAnimation(), fakeAnimation()];
    Object.defineProperty(ShadowRoot.prototype, 'getAnimations', { configurable: true, value: () => animations });
    const svg = canvas();
    const stage = mountScene(svg, ANIMATED);
    const host = document.querySelector<HTMLElement>('.oak-scene');
    expect(svg.classList.contains(PLAYED_CLASS)).toBe(true);
    expect(document.querySelectorAll('style')).toHaveLength(0);
    expect(host?.shadowRoot?.querySelectorAll('[data-id="a"]')).toHaveLength(1);
    // The canvas is at half its size: 10 px of screen are 20 of the page, and 20 units more to the left are 40.
    expect([host?.style.left, host?.style.top, host?.style.width]).toEqual(['-20px', '20px', '280px']);
    stage?.seek(750);
    expect(animations.map(({ currentTime }) => currentTime)).toEqual([750, 750]);
    expect(animations[0]?.pause).toHaveBeenCalledOnce();
    stage?.remove();
    expect(document.querySelector('.oak-scene')).toBeNull();
    expect(svg.classList.contains(PLAYED_CLASS)).toBe(false);
  });

  it('does nothing with a text that is not a drawing', () => {
    const svg = canvas();
    expect(mountScene(svg, 'no')).toBeUndefined();
    expect(svg.classList.contains(PLAYED_CLASS)).toBe(false);
  });
});
