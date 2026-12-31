import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { speakIn } from './i18n/request-lang.js';
import { checkDrift, mapRepo } from './map.js';

describe('checkDrift after a reading that the limit of files cut short', () => {
  let dir: string;
  let diagram: string;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'oak-drift-'));
    diagram = join(dir, 'map.oak');
    await mkdir(join(dir, 'src', 'orders'), { recursive: true });
    await mkdir(join(dir, 'src', 'users'), { recursive: true });
    await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'shop', dependencies: { pg: '^8' } }));
    await writeFile(join(dir, 'src', 'orders', 'order.ts'), "import { user } from '../users/user.js';\n");
    await writeFile(join(dir, 'src', 'users', 'user.ts'), "import { Pool } from 'pg';\n");
    await mapRepo(dir, { outPath: diagram });
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it.each([2, Number.NaN, 0])('does not write with a limit of %s, and says why in both languages', async (maxFiles) => {
    const before = await readFile(diagram, 'utf8');
    const english = await speakIn('en', () => checkDrift(dir, diagram, { maxFiles, write: true }));
    const spanish = await speakIn('es', () => checkDrift(dir, diagram, { maxFiles, write: true }));
    expect(english.report.gone).not.toEqual([]);
    expect(english.updated).toBeUndefined();
    expect(english.summary).toContain('was not written');
    expect(spanish.summary).toContain('No se escribió');
    expect(await readFile(diagram, 'utf8')).toBe(before);
  });

  it('warns without write too, and writes when all was read', async () => {
    const { summary } = await speakIn('en', () => checkDrift(dir, diagram, { maxFiles: 2 }));
    expect(summary).toContain('only 2 files were read');
    expect(summary).not.toContain('was not written');
    await mkdir(join(dir, 'src', 'web'), { recursive: true });
    await writeFile(join(dir, 'src', 'web', 'main.ts'), "import { user } from '../users/user.js';\n");
    expect((await checkDrift(dir, diagram, { write: true })).updated).toBe(diagram);
    expect(await readFile(diagram, 'utf8')).toContain('src/web');
  });

  it('keeps the format of a .json that a person wrote', async () => {
    const json = join(dir, 'map.json');
    await mapRepo(dir, { outPath: json });
    const byHand = (await readFile(json, 'utf8')).replace(/^\{\n {2}/, '{   ').trimEnd();
    await writeFile(json, byHand);
    await mkdir(join(dir, 'src', 'mail'), { recursive: true });
    await writeFile(join(dir, 'src', 'mail', 'send.ts'), "import { user } from '../users/user.js';\n");
    expect((await checkDrift(dir, json, { write: true })).updated).toBe(json);
    const written = await readFile(json, 'utf8');
    expect(written).toContain('src/mail');
    expect(written.startsWith('{   "')).toBe(true);
    expect(written.endsWith('}')).toBe(true);
  });
});
