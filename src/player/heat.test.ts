import { describe, expect, it } from 'vitest';
import { deltaOf, withDelta } from './heat.js';

describe('the drawings of a heat map', () => {
  it.each([
    ['one value', '<svg><rect fill="#fff"/><text>1 < 2</text></svg>', '<svg><rect fill="#000"/><text>9</text></svg>'],
    ['the same', '<svg><g/></svg>', '<svg><g/></svg>'],
    ['another number of pieces', '<svg><g/></svg>', '<svg><g/><g/></svg>'],
    ['text before the first piece', 'a<svg/>', 'b<svg/>'],
  ])('come back whole: %s', (_name, base, other) => {
    expect(withDelta(base, deltaOf(base, other))).toBe(other);
  });

  it('keeps only what changes', () => {
    expect(deltaOf('<a/><b/><c/>', '<a/><d/><c/>')).toEqual([[1, '<d/>']]);
  });
});
