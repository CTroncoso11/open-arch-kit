import type { ReviewCheck } from '../lib.js';

export const check: ReviewCheck = {
  name: 'faulty',
  about: 'A text with a z is wrong, and a long list throws.',
  async run(review) {
    await review.each({
      name: 'texts',
      usual: 8,
      long: 8,
      make: (random, index) => `first line\n${index} ${'ab'.repeat(random.between(1, 9))}z${random.below(99)}\nlast line`,
      test: (text) => (text.includes('z') ? { what: 'it has a z', expected: 'no z', got: text } : undefined),
    });
    await review.each({
      name: 'lists',
      usual: 2,
      long: 2,
      make: (random) => ({ list: Array.from({ length: 6 }, () => random.below(100)), other: 'x' }),
      accepts: ({ list }) => Array.isArray(list),
      test: ({ list }) => {
        if (list.length > 2) throw new TypeError(`${list.length} items`);
        return undefined;
      },
    });
  },
};
