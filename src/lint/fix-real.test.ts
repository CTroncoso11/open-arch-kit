import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runLint } from './cli.js';

const OWN = 'flow right\n# mine\na "One" @ 0,0\nb "Two" @ 200,0\nc "Three" @ 400,0\na -> c : goes [via: [250 30]]  # by hand\n';

/** The whole way with the real engine: a line that a person placed over a box. */
describe('oak lint --fix with a line placed by hand', () => {
  const fileOf = (): string => {
    const path = join(mkdtempSync(join(tmpdir(), 'oak-lint-')), 'own.oak');
    writeFileSync(path, OWN);
    return path;
  };
  const run = async (...args: string[]): Promise<{ code: number; said: string }> => {
    let said = '';
    const code = await runLint(args, { out: (text) => (said += `${text}\n`), err: (text) => (said += `${text}\n`) });
    return { code, said };
  };

  it('says it, and leaves it alone', async () => {
    const path = fileOf();
    const { code, said } = await run('--fix', path);
    expect(code).toBe(1);
    expect(said).toContain('--manual-routes');
    expect(readFileSync(path, 'utf8')).toBe(OWN);
  });

  it('puts it right only when the person lets it', async () => {
    const path = fileOf();
    expect((await run('--fix', '--manual-routes', path)).code).toBe(0);
    expect(readFileSync(path, 'utf8')).toBe(OWN.replace(' [via: [250 30]]', ''));
  });
});
