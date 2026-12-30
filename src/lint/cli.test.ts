import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { StalePatchError, type FixResult } from 'oak-format/engine/visual-lint/fixes.js';
import { revisionOf } from 'oak-format/engine/visual-lint/lint.js';
import { RULE_IDS } from 'oak-format/engine/visual-lint/policy.js';
import { reportOf } from 'oak-format/engine/visual-lint/report.js';
import type { Finding, Report } from 'oak-format/engine/visual-lint/types.js';
import { runLint } from './cli.js';
import type { LintEngine } from './engine.js';

/** A finding of the fake engine for each line that says BAD (blocks) or HALF (left unmeasured). */
function fakeReport(text: string): Report {
  const report = reportOf([], { profile: 'standard', revision: revisionOf(text), rules: RULE_IDS, themes: ['light'], widths: [null], pages: 1 });
  const findings = text.split('\n').flatMap((line, i): Finding[] =>
    line.includes('BAD')
      ? [{ key: `G04|${line}`, id: 'G04', rule: 'label-overlap', severity: 'critical', blocking: true, subject: ['a'], paths: [], context: { theme: 'light', width: null, scenario: '', timeMs: 0 }, measurement: { value: 3, unit: 'px', operator: '<=', threshold: 0 }, source: { from: 0, to: 0, line: i + 1, col: 1, endCol: 2 }, evidence: { confidence: 'verified' }, message: 'two labels\noverlap', suggestions: [], occurrences: [] }]
      : [],
  );
  const complete = !text.includes('HALF');
  const status = findings.length > 0 ? 'fail' : complete ? 'pass' : 'incomplete';
  return { ...report, findings, complete, status, ok: status === 'pass' };
}

let onFix: () => void = () => undefined;

const engine: LintEngine = {
  lint: (text) => Promise.resolve(fakeReport(text)),
  fix: (text) => {
    const from = text.indexOf('BAD');
    const fixed = text.replace('BAD', 'good');
    const patch = from < 0 ? undefined : { id: 'p1', revision: revisionOf(text), edits: [{ from, to: from + 3, insert: 'good' }], findings: [] };
    onFix();
    const result: FixResult = { revision: revisionOf(text), ...(patch ? { patch } : {}), text: fixed, before: fakeReport(text), after: fakeReport(fixed), changed: patch ? ['a'] : [], left: [] };
    return Promise.resolve(result);
  },
  apply: (text, patch) => {
    if (patch.revision !== revisionOf(text)) throw new StalePatchError('stale');
    return patch.edits.reduceRight((t, e) => t.slice(0, e.from) + e.insert + t.slice(e.to), text);
  },
};

let dir = '';
let out: string[] = [];
let err: string[] = [];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'oak-lint-'));
  [out, err, onFix] = [[], [], () => undefined];
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const file = (name: string, text: string): string => {
  const path = join(dir, name);
  writeFileSync(path, text);
  return path;
};
const lint = (...argv: string[]): Promise<number> => runLint(argv, { out: (t) => out.push(t), err: (t) => err.push(t) }, engine);
const config = (value: unknown): string => file('oak-lint.json', JSON.stringify(value));

describe('lint', () => {
  it('exits 0, 1 or 3 by what the drawing has', async () => {
    expect(await lint(file('ok.oak', 'fine'))).toBe(0);
    expect(await lint(file('half.oak', 'HALF'))).toBe(3);
    expect(await lint(dir)).toBe(3);
    file('bad.oak', 'x\nBAD');
    expect(await lint(dir)).toBe(1);
  });

  it('writes one line for each finding, with its place, and a summary', async () => {
    const path = file('bad.oak', 'x\nBAD');
    await lint(path, '--lang', 'en');
    expect(out).toEqual([`${path}:2:1: G04 label-overlap [critical, blocks] two labels overlap`, 'FAIL · files: 1 · findings: 1 · blocking: 1']);
  });

  it.each([[['--profile', 'nope']], [['--widths', '0']], [['--themes', 'blue']], [['--rules', 'Z99']], [['--rules', 'G04', '--skip', 'R02']], [['--dry-run']], [['--format', 'xml']], [['--nope']]])('exits 2 for %j', async (flags) => {
    expect(await lint(file('ok.oak', 'fine'), ...flags)).toBe(2);
    expect(err.join()).not.toBe('');
  });

  it('exits 2 without files, for another kind of file and for a folder without diagrams', async () => {
    expect(await lint()).toBe(2);
    expect(await lint(join(dir, 'no.oak'))).toBe(2);
    expect(await lint(file('a.mmd', 'x'))).toBe(2);
    rmSync(join(dir, 'a.mmd'));
    file('package.json', '{"type":"module"}');
    expect(await lint(dir)).toBe(2);
  });

  it('reads the diagrams of a folder, also a broken one, and not other .json', async () => {
    mkdirSync(join(dir, 'sub'));
    file('package.json', '{"type":"module"}');
    file('sub/a.json', '{"type":"flow"}');
    file('b.json', '{"type": "er", BROKEN');
    await lint(dir, '--format', 'json');
    expect((JSON.parse(out.join('')) as { files: { file: string }[] }).files.map((f) => f.file)).toEqual([join(dir, 'b.json'), join(dir, 'sub', 'a.json')]);
  });

  it.each([{ profile: 'nope' }, { other: 1 }, { exceptions: [{ rule: 'G04', subject: 'a' }] }, { exceptions: [{ rule: 'G04', subject: 'a', reason: 'x', until: 'soon' }] }, { limits: { nothing: 1 } }])(
    'exits 2 for the config %j',
    async (value) => {
      config(value);
      expect(await lint(file('ok.oak', 'fine'))).toBe(2);
      expect(err.join()).toContain('oak-lint.json');
    },
  );

  it('does not block what the baseline has, and blocks what is new', async () => {
    const path = file('bad.oak', 'BAD');
    const base = join(dir, 'base.json');
    expect(await lint(path, '--write-baseline', base)).toBe(0);
    expect(await lint(path, '--baseline', base)).toBe(0);
    expect(out.join('\n')).toContain('ya estaba');
    writeFileSync(path, 'BAD\nBAD two');
    expect(await lint(path, '--baseline', base)).toBe(1);
  });

  it('exits 2 for a baseline of another profile or that cannot be read', async () => {
    const path = file('bad.oak', 'BAD');
    const base = join(dir, 'base.json');
    await lint(path, '--write-baseline', base);
    writeFileSync(base, readFileSync(base, 'utf8').replace('"standard"', '"strict"'));
    expect(await lint(path, '--baseline', base)).toBe(2);
    expect(await lint(path, '--baseline', join(dir, 'none.json'))).toBe(2);
  });

  it('--fix writes the file and exits with what is left', async () => {
    const path = file('bad.oak', 'a\nBAD\nc');
    expect(await lint(path, '--fix')).toBe(0);
    expect(readFileSync(path, 'utf8')).toBe('a\ngood\nc');
  });

  it('--fix --dry-run shows the change and writes nothing', async () => {
    const path = file('bad.oak', 'a\nBAD\nc');
    expect(await lint(path, '--fix', '--dry-run')).toBe(1);
    expect(out.join('\n')).toContain('-BAD\n+good');
    expect(readFileSync(path, 'utf8')).toBe('a\nBAD\nc');
  });

  it('--fix does not write over a file that changed meanwhile', async () => {
    const path = file('bad.oak', 'BAD');
    onFix = () => writeFileSync(path, 'BAD edited');
    expect(await lint(path, '--fix')).toBe(2);
    expect(readFileSync(path, 'utf8')).toBe('BAD edited');
  });
});
