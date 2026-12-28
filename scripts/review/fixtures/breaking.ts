import type { ReviewCheck } from '../lib.js';

export const check: ReviewCheck = {
  name: 'breaking',
  about: 'It breaks after one case.',
  async run(review) {
    review.count();
    throw new Error('broken on purpose');
  },
};
