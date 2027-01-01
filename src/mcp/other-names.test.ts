import { describe, expect, it } from 'vitest';
import { runCommand } from '../commands/index.js';
import { speakIn } from '../i18n/request-lang.js';
import { SourceError } from '../source.js';
import { assertSound, openText } from './all-problems.js';

const problemsOf = (text: string): Promise<string[]> =>
  speakIn('en', async () => {
    try {
      await assertSound(openText(text, 'a.oak'));
      return [];
    } catch (err) {
      if (!(err instanceof SourceError)) throw err;
      return err.diagnostics.map(({ line, message }) => `${line}: ${message}`);
    }
  });

describe('a mistake is put right in one go', () => {
  it('the color of a box says its fields and the format that they need', async () => {
    const [problem, ...more] = await problemsOf('flow down\na "A" [color: red]\nb "B"\na -> b\n');
    expect(more).toEqual([]);
    expect(problem).toMatch(/^2: .*“color”.* → write `fill` .* `stroke` .*`format 6`/);
  });

  it('a color of a connection is not the one of a box', async () => {
    expect(await problemsOf('flow down\na "A"\nb "B"\na -> b [stroke: red]\n')).toEqual([expect.stringMatching(/^4: .*“stroke”.* → write `color`$/)]);
  });

  it('a file without its format also tells what is behind it, and nothing that the format puts right', async () => {
    const problems = await problemsOf('flow down\na "A" [stroke: green]\nb "B" [stroke: red]\nc "C" [stroke: pinkish]\na -> b\n');
    expect(problems).toHaveLength(2);
    expect(problems[0]).toMatch(/^2: .*add `format 2`/);
    expect(problems[1]).toMatch(/^4: .*pinkish/);
    expect(await problemsOf('flow down format 2\na "A" [stroke: green]\nb "B" [stroke: red]\na -> b\n')).toEqual([]);
  });
});

describe('an argument that a command does not have', () => {
  const doc = { type: 'flow', nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], edges: [{ from: 'a', to: 'b' }] };
  const style = (args: object): string | undefined => speakIn('en', () => runCommand(doc, { name: 'style', args }, { boxes: {} }).refused);

  it('is refused with the one to use, also next to a good one', () => {
    expect(style({ ids: ['a->b'], dashed: true })).toBe('style: There is no argument "dashed": use line: "dashed".');
    expect(style({ ids: ['a->b'], color: 'red', dashed: true })).toContain('line: "dashed"');
    expect(style({ ids: ['a->b'], line: 'dashed' })).toBeUndefined();
  });

  it('without a better name, says the ones that it takes', () => {
    expect(style({ ids: ['a'], zzz: 1 })).toMatch(/"zzz"\. It takes: ids, /);
  });
});
