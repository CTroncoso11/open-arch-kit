import { casesFrom, documentOf, freePort, type ReviewCheck } from '../lib.js';

export const check: ReviewCheck = {
  name: 'good',
  about: 'It finds nothing.',
  async run(review) {
    await review.each({ name: 'documents', usual: 5, long: 9, make: (random) => documentOf(random), test: () => undefined });
    await review.each({ name: 'list', ...casesFrom(['a', 'b']), test: () => undefined });
    if ([4800, 4801, 4900].includes(await freePort())) review.note('forbidden port');
  },
};
