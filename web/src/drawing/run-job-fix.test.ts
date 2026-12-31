import { afterEach, describe, expect, it, vi } from 'vitest';
import { elkWasmResponse } from '../test/elk-wasm';
import type { FixJob } from './protocol';

const lint = vi.hoisted(() => vi.fn());
vi.mock('oak-format/engine/visual-lint/lint.js', async (original) => {
  const real = await original<typeof import('oak-format/engine/visual-lint/lint.js')>();
  return { ...real, lint: lint.mockImplementation(real.lint) };
});
vi.mock('oak-format/engine/platform/index.js', async () => ({ platform: (await import('./platform.ts')).platform }));

import { runJob } from './run-job';

const TEXT = 'flow right\na "A" @ 0,0\nb "B" @ 100,20\nc "C" @ 400,0\n\na -> c\n';
const JOB: FixJob = { kind: 'fix', text: TEXT, format: 'oak' };

async function fixOf(job: FixJob) {
  vi.stubGlobal('fetch', async () => elkWasmResponse());
  const outcome = await runJob(job);
  if (outcome.type !== 'done' || outcome.result.kind !== 'fix') throw new Error(JSON.stringify(outcome));
  return outcome.result.fix;
}

describe('the job that looks for a fix', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    lint.mockClear();
  });

  it('looks at the text as it is one time', async () => {
    const fix = await fixOf(JOB);
    expect(fix.patch).toBeDefined();
    expect(fix.before.findings.some(({ id }) => id === 'G02')).toBe(true);
    expect(lint.mock.calls.filter(([text]) => text === TEXT)).toHaveLength(1);
  });

  it('does not make a person wait more than some seconds', async () => {
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (now += 10_000));
    const fix = await fixOf(JOB);
    expect(fix.patch).toBeUndefined();
    expect(fix.left.length).toBeGreaterThan(0);
    expect(fix.left.map(({ reason }) => reason)).toContain('time');
  });
});
