// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { patchLines } from './patch-lines';

const line = (words: string): string => `<span>${words}</span>`;
const many = (count: number): string[] => Array.from({ length: count }, (_, i) => line(`línea ${i}`));

describe('patchLines', () => {
  it('leaves in the page what the new lines say, whatever changed', () => {
    const steps = [['a', 'b', 'c'], ['a', 'x', 'c'], ['a', 'x', 'n', 'c'], ['c'], [], ['z', 'c']].map((words) => words.map(line));
    const host = document.createElement('div');
    let prev: string[] = [];
    for (const next of steps) {
      patchLines(host, prev, next);
      expect(host.innerHTML).toBe(next.join(''));
      prev = next;
    }
  });

  it('a letter in a file of 2,000 lines touches only its line', () => {
    const host = document.createElement('div');
    const before = many(2000);
    patchLines(host, [], before);
    const nodes = [...host.children];
    patchLines(host, before, before.with(1000, line('otra')));
    const moved = nodes.filter((node, i) => host.children[i] !== node);
    expect(moved.length).toBeLessThanOrEqual(1);
    expect(host.children[1000]?.textContent).toBe('otra');
  });
});
