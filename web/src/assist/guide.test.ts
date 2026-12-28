import { describe, expect, test } from 'vitest';
import { chapterOf } from '../../../src/assist/guide-book.ts';
import { loadGuideBook } from './guide';

describe('the guide in the browser', () => {
  test.each([
    ['oak', '# Lenguaje'],
    ['json', '# open-arch-kit'],
  ] as const)('cuts the %s reference', async (format, head) => {
    const book = await loadGuideBook(format);
    expect(book.format).toBe(format);
    expect(book.core.startsWith(head)).toBe(true);
    expect(chapterOf(book, 'styles')?.text).toContain('dos o más elementos');
  });

  test('is loaded once', () => {
    expect(loadGuideBook('oak')).toBe(loadGuideBook('oak'));
  });
});
