import { describe, expect, it } from 'vitest';
import { onlyNotNull } from './not-null-filter.js';

const same = (a: string, b: string): boolean => a === b;

describe('onlyNotNull', () => {
  it.each([
    ['parent_id IS NOT NULL', ['parent_id']],
    ['(parent_id IS NOT NULL)', ['parent_id']],
    ['([parent_id] IS NOT NULL)', ['parent_id']],
    ['([a] IS NOT NULL AND [b] IS NOT NULL)', ['a', 'b']],
    ['((a IS NOT NULL) AND ("The ""b""" is not null))', ['a', 'The "b"']],
  ])('accepts %s', (filter, columns) => {
    expect(onlyNotNull(filter, columns, same)).toBe(true);
  });

  it.each([
    ['', ['a']],
    ['deleted_at IS NULL', ['a']],
    ['(other IS NOT NULL)', ['a']],
    ['([a] IS NOT NULL AND [active]=(1))', ['a']],
    ['((a IS NOT NULL) OR (b IS NOT NULL))', ['a', 'b']],
    ['(a IS NOT NULL) = false', ['a']],
    ['NOT (a IS NOT NULL)', ['a']],
  ])('refuses %s', (filter, columns) => {
    expect(onlyNotNull(filter, columns, same)).toBe(false);
  });
});
