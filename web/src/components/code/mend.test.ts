import { describe, expect, it } from 'vitest';
import { analyze } from 'oak-format/engine/analysis/analyze.js';
import type { Fix } from 'oak-format/engine/analysis/types.js';
import { mended } from './mend';

const mend = (read: string, fix: Fix, caret = 0): { text: string; caret: number } | undefined => {
  const now = read.replaceAll('\r\n', '\n');
  const change = mended(read, fix, caret);
  return change && { text: now.slice(0, change.from) + change.insert + now.slice(change.to), caret: change.caret };
};

describe('a fix as only one piece', () => {
  const two: Fix = { kind: 'use', word: 'pedido', edits: [{ from: 7, to: 8, insert: 'pedido' }, { from: 0, to: 1, insert: 'pedido' }] };

  it('takes all its edits, in any order, and leaves the caret after the first', () => {
    expect(mend('x -> a x', two)).toEqual({ text: 'pedido -> a pedido', caret: 6 });
  });

  it('counts the line ends of the file, and gives those of the text area', () => {
    const read = 'flow\r\na "A"\r\nb\r\n';
    const from = read.indexOf('b');
    expect(mend(read, { kind: 'use', word: 'api', edits: [{ from, to: from + 1, insert: 'api' }] })).toEqual({ text: 'flow\na "A"\napi\n', caret: 14 });
  });

  it('what is created goes somewhere else: the caret stays on its word', () => {
    const read = 'a -> b\n';
    expect(mend(read, { kind: 'create', what: 'node', name: 'z', edits: [{ from: 0, to: 0, insert: 'z "Z"\n' }] }, 5)).toEqual({ text: 'z "Z"\na -> b\n', caret: 11 });
  });

  it('the real fix of a wrong name leaves a text without that problem', () => {
    const read = 'flow right format 3\r\nstyle .critico [weight: 3]\r\na "A" [class: critco]\r\n';
    const { problems } = analyze(read);
    const fix = problems.flatMap(({ fixes }) => fixes)[0];
    if (!fix) throw new Error('no fix');
    const out = mend(read, fix);
    expect(out?.text).toContain('[class: critico]');
    expect(analyze(out?.text ?? '').problems).toEqual([]);
  });
});
