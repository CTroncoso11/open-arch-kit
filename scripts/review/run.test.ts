import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CheckResult, ReviewRun } from './report.js';
import { CHECKS, runChecks } from './run.js';

const FOLDER = join(import.meta.dirname, 'fixtures');
const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe('runChecks', () => {
  let out = '';
  let run: ReviewRun;
  const result = (name: string): CheckResult => {
    const found = run.results.find((one) => one.name === name);
    if (!found) throw new Error(`no result of ${name}`);
    return found;
  };

  beforeAll(async () => {
    out = mkdtempSync(join(tmpdir(), 'oak-review-'));
    run = await runChecks({ names: ['hanging', 'good', 'faulty', 'empty', 'breaking'], seed: 7, folder: FOLDER, out, limits: { work: 18_000, kill: 25_000 } });
  }, 90_000);
  afterAll(() => rmSync(out, { recursive: true, force: true }));

  it('gives the results in the order that was asked', () => {
    expect(run.results.map(({ name, cases, outcome }) => [name, cases, outcome])).toEqual([
      ['hanging', 1, 'hangs'],
      ['good', 7, 'ok'],
      ['faulty', 10, 'faults'],
      ['empty', 0, 'no cases'],
      ['breaking', 1, 'breaks'],
    ]);
  });

  it('stops what hangs with the programs it opened, and says where it was', () => {
    expect(isAlive(Number(readFileSync(join(out, 'hanging', 'pid'), 'utf8')))).toBe(false);
    expect(result('hanging').faults).toMatchObject([{ what: 'the check does not end', repeat: 'npm run review -- hanging --seed 7 --case loops:1' }]);
  });

  it('tells each fault once, with the smallest input and the command to repeat it', () => {
    const [text, list] = result('faulty').faults;
    expect(result('faulty').faults).toHaveLength(2);
    expect(text).toMatchObject({ what: 'it has a z', got: 'z', times: 8, repeat: 'npm run review -- faulty --seed 7 --case texts:0' });
    expect(readFileSync(join(out, 'faulty', '01-it-has-a-z.oak'), 'utf8')).toBe('z');
    expect(list).toMatchObject({ got: expect.stringContaining('3 items'), times: 2 });
    expect(list?.what).toMatch(/^throws TypeError at faulty\.ts:\d+:\d+$/);
  });

  it('says why a check broke', () => {
    expect(result('breaking').faults[0]?.got).toContain('broken on purpose');
  });

  it('writes the report and takes away the temporary files', () => {
    const report = readFileSync(join(out, 'report.md'), 'utf8');
    for (const text of ['Seed 7', '| good | 7 |', '- not written', 'npm run review -- faulty --seed 7 --case texts:0']) expect(report).toContain(text);
    expect(existsSync(join(out, 'faulty', 'tmp'))).toBe(false);
  });

  it('runs only one case', async () => {
    const one = await runChecks({ names: ['faulty'], seed: 7, only: 'texts:3', folder: FOLDER, out });
    expect(one.results[0]).toMatchObject({ cases: 1, faults: [{ what: 'it has a z', times: 1 }] });
  }, 30_000);

  it('has a file for each check', async () => {
    for (const name of CHECKS) expect(existsSync(join(import.meta.dirname, `${name}.ts`)), name).toBe(true);
  });
});
