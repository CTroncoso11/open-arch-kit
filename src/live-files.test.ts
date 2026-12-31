import { chmod, lstat, mkdir, mkdtemp, readFile, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listFiles, listedEntry } from './live-files.js';
import { writeAtomic } from './mcp/document.js';

const FLOW = JSON.stringify({ type: 'flow', title: 'Flujo', nodes: [{ id: 'a', label: 'A' }], edges: [] });

describe('listedEntry', () => {
  it('describes a diagram the files list shows', () => {
    expect(listedEntry('a/b/c/flow.json', FLOW)).toEqual({ path: 'a/b/c/flow.json', format: 'json', kind: 'flow', title: 'Flujo', valid: true });
  });

  it.each([
    ['a missing file', 'flow.json', undefined],
    ['a JSON file that is not a diagram', 'package.json', '{"name":"x"}'],
    ['an unsupported extension', 'notes.txt', 'flow'],
    ['a file deeper than the list looks', 'a/b/c/d/flow.json', FLOW],
    ['a skipped folder', 'node_modules/flow.json', FLOW],
    ['a hidden folder', '.cache/flow.json', FLOW],
  ])('leaves out %s', (_label, rel, text) => {
    expect(listedEntry(rel, text)).toBeUndefined();
  });
});

describe('with a folder', () => {
  let dir = '';
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'oak-files-'));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('a save keeps the link and who may read the file', async () => {
    await mkdir(join(dir, 'real'));
    const real = join(dir, 'real', 'flow.json');
    await writeFile(real, 'old');
    await chmod(real, 0o600);
    await symlink(real, join(dir, 'flow.json'));
    await writeAtomic(join(dir, 'flow.json'), 'new');
    expect((await lstat(join(dir, 'flow.json'))).isSymbolicLink()).toBe(true);
    expect(await readFile(real, 'utf8')).toBe('new');
    expect((await stat(real)).mode & 0o777).toBe(0o600);
  });

  it('a save makes a file that is not there', async () => {
    await writeAtomic(join(dir, 'new.json'), 'text');
    expect(await readFile(join(dir, 'new.json'), 'utf8')).toBe('text');
  });

  it('who reads during a save finds one whole text or the other', async () => {
    const file = join(dir, 'flow.json');
    const texts = ['a', 'b'].map((letter) => letter.repeat(2_000_000));
    await writeFile(file, texts[0] ?? '');
    let isSaving = true;
    const saving = (async () => {
      for (let i = 1; i <= 20; i++) await writeAtomic(file, texts[i % 2] ?? '');
      isSaving = false;
    })();
    const lengths = new Set<number>();
    while (isSaving) lengths.add((await readFile(file, 'utf8')).length);
    await saving;
    expect([...lengths]).toEqual([2_000_000]);
  });

  it('the list has every file in order, and sees each change', async () => {
    const old = new Date(Date.now() - 60_000);
    const names = Array.from({ length: 40 }, (_x, i) => `f${String(i).padStart(2, '0')}.json`);
    for (const name of names) {
      await writeFile(join(dir, name), FLOW);
      await utimes(join(dir, name), old, old);
    }
    expect((await listFiles(dir)).map(({ path }) => path)).toEqual(names);
    expect((await listFiles(dir)).every(({ title }) => title === 'Flujo')).toBe(true);
    await writeFile(join(dir, 'f07.json'), FLOW.replace('Flujo', 'Otro1'));
    await rm(join(dir, 'f08.json'));
    const now = await listFiles(dir);
    expect(now).toHaveLength(39);
    expect(now.find(({ path }) => path === 'f07.json')?.title).toBe('Otro1');
  });
});
