// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { resetTransform, shifted } from './shifted';
import { wheelFactor } from './wheel';

describe('wheelFactor', () => {
  it('counts pixels, lines and pages', () => {
    expect(wheelFactor({ deltaMode: 0, deltaY: -100 }, 800)).toBeCloseTo(Math.exp(0.2));
    expect(wheelFactor({ deltaMode: 1, deltaY: 3 }, 800)).toBeCloseTo(Math.exp(-0.096));
    expect(wheelFactor({ deltaMode: 2, deltaY: 1 }, 800)).toBeCloseTo(Math.exp(-1.6));
  });
});

describe('shifted', () => {
  it('goes after what the element has, and resetTransform puts that back', () => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    for (const before of [null, 'rotate(30)']) {
      el.setAttribute('transform', shifted(before, 3, 4));
      expect(el.getAttribute('transform')).toBe(before === null ? 'translate(3 4)' : 'rotate(30) translate(3 4)');
      resetTransform(el, before);
      expect(el.getAttribute('transform')).toBe(before);
    }
  });
});
