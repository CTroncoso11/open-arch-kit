// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import { moveOldNames } from './old-names';

beforeEach(() => localStorage.clear());

it('moves the old settings once, keeps newer ones and leaves other keys alone', () => {
  localStorage.setItem('dk-ui', 'theme');
  localStorage.setItem('dk-recent', 'old');
  localStorage.setItem('oak-recent', 'new');
  localStorage.setItem('other', 'x');
  moveOldNames(localStorage);
  expect({ ...localStorage }).toEqual({ 'oak-ui': 'theme', 'oak-recent': 'new', other: 'x' });
});

it('does not carry over the single assistant key, which had no service of its own', () => {
  localStorage.setItem('dk-assist-key', 'sk-ant-old');
  localStorage.setItem('dk-assist', '{}');
  moveOldNames(localStorage);
  expect(localStorage).toHaveLength(0);
});
