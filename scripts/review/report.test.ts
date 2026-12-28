import { describe, expect, it } from 'vitest';
import type { Fault } from './lib.js';
import { faultText, isRight, reportMarkdown, tableText, type CheckResult } from './report.js';

const FAULT: Fault = { what: 'it | loses\na line', expected: 'a', got: '```\nb', input: 'out/review/x/01.oak', times: 2, repeat: 'npm run review -- x --seed 1' };
const result = (more: Partial<CheckResult> = {}): CheckResult => ({ name: 'x', about: 'About x.', cases: 10, ms: 1234, outcome: 'ok', faults: [], notes: [], ...more });

describe('the report', () => {
  it('is right only when there are checks and all are', () => {
    expect(isRight([result()])).toBe(true);
    expect(isRight([])).toBe(false);
    for (const outcome of ['faults', 'no cases', 'hangs', 'breaks'] as const) expect(isRight([result(), result({ outcome })])).toBe(false);
  });

  it('lines up the table', () => {
    expect(tableText([result(), result({ name: 'old-files', outcome: 'hangs', faults: [FAULT] })])).toBe(['check      cases  time   result', 'x          10     1.2 s  ok', 'old-files  10     1.2 s  hangs, 1 fault'].join('\n'));
  });

  it('prints a fault with all that is needed to repeat it', () => {
    expect(faultText('x', FAULT).split('\n').slice(0, 1)).toEqual(['FAULT x: it | loses']);
    for (const text of ['(2 cases)', FAULT.input, FAULT.repeat, 'expected: a']) expect(faultText('x', FAULT)).toContain(text);
  });

  it('writes Markdown that an input cannot break', () => {
    const text = reportMarkdown({ seed: 1, isLong: true, ms: 10, results: [result({ outcome: 'faults', faults: [FAULT], notes: ['a note'] })] });
    expect(text).toContain('### it | loses a line (2 cases)');
    expect(text).toContain('````text\n');
    expect(text).toContain('- a note');
    expect(text).toContain('Seed 1, long');
  });
});
