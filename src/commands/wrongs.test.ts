import { describe, expect, it, vi } from 'vitest';
import * as names from 'oak-format/engine/model/look/names.js';
import type { JsonObject } from '../model/index.js';
import { newProblem } from './wrongs.js';

vi.mock('oak-format/engine/model/look/names.js', async (original) => {
  const real = await original<typeof names>();
  return { ...real, lookIssues: vi.fn(real.lookIssues) };
});

const flow = (className?: string): JsonObject => ({
  type: 'flow',
  format: 2,
  nodes: [{ id: 'a', label: 'A', ...(className === undefined ? {} : { class: className }) }],
  edges: [],
});

describe('newProblem', () => {
  it('reads each document once, also over several edits', () => {
    const [first, second, third] = [flow(), flow(), flow()];
    expect(newProblem(first, second)).toBeUndefined();
    expect(newProblem(second, third)).toBeUndefined();
    expect(names.lookIssues).toHaveBeenCalledTimes(3);
  });

  it('says what the edit broke, and looks again when what the file shares is other', () => {
    const [before, after] = [flow(), flow('gone')];
    expect(newProblem(before, after)).toContain('gone');
    const shared = { colors: {}, styles: { '.gone': { fill: '#ff0000', order: 0 } } };
    expect(newProblem(before, after, shared)).toBeUndefined();
    expect(newProblem(before, after, { colors: {}, styles: {} })).toContain('gone');
  });
});
