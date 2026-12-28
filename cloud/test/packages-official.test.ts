import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { CloudApp } from '../src/app.js';
import { DEFAULT_PACKAGES_DIR, optionsFromEnv, resolveConfig } from '../src/config.js';
import { packages } from '../src/db/schema.js';
import { Client } from './helpers.js';
import { API, at, names, open, packText, page, startCloud } from './packages-helpers.js';

let app: CloudApp | undefined;
const dirs: string[] = [];
const newDir = async (): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), 'oak-packs-'));
  dirs.push(dir);
  return dir;
};
afterEach(async () => {
  await app?.close();
  app = undefined;
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

describe('the packages made by Oak', () => {
  it('go to the database at start, only the new versions', async () => {
    const [packagesDir, dataDir] = [await newDir(), await newDir()];
    const start = async (): Promise<Client> => {
      await app?.close();
      app = await startCloud({ packagesDir, dataDir });
      return new Client(app.url);
    };
    const write = (version: number, title: string): Promise<void> => writeFile(join(packagesDir, 'looks.oakpack'), packText('oak/looks', { version, title, author: 'Oak', license: 'CC0-1.0' }));
    await write(1, 'Looks');
    await writeFile(join(packagesDir, 'broken.oakpack'), 'web -> api');
    await writeFile(join(packagesDir, 'other.oakpack'), packText('acme/other'));
    await writeFile(join(packagesDir, 'readme.txt'), packText('oak/readme'));
    let c = await start();
    expect(names(await page(c))).toEqual(['oak/looks']);
    expect((await open(c, 'oak/looks')).package).toMatchObject({ title: 'Looks', author: 'Oak', license: 'CC0-1.0', official: true, level: 'public', kinds: ['styles'] });

    await write(2, 'Looks 2');
    c = await start();
    expect(await open(c, 'oak/looks')).toMatchObject({ version: 2, latest: 2, package: { title: 'Looks 2' } });
    expect(await c.json('GET', at('oak/looks', '/versions/1'))).toMatchObject({ version: 1, latest: 2, text: expect.stringContaining('title: Looks,') });

    await write(2, 'Changed');
    expect(await open(await start(), 'oak/looks')).toMatchObject({ version: 2, package: { title: 'Looks 2' } });
  });

  it('are all taken from the folder of the repository', async () => {
    app = await startCloud({ packagesDir: DEFAULT_PACKAGES_DIR });
    const rows = await app.db.select({ owner: packages.owner, version: packages.latestVersion }).from(packages);
    expect(rows).toHaveLength(24);
    expect(rows.every(({ owner }) => owner === 'oak')).toBe(true);
  });
});

describe('the settings', () => {
  it('read who reviews and how many reports hide', () => {
    const config = resolveConfig(optionsFromEnv({ OAK_REVIEWERS: 'a, b, ,c', PACKAGE_REPORTS_TO_HIDE: '4' }));
    expect([...config.reviewers]).toEqual(['a', 'b', 'c']);
    expect(config.packageReportsToHide).toBe(4);
    const without = resolveConfig(optionsFromEnv({ OAK_REVIEWERS: '' }));
    expect([without.reviewers.size, without.packageReportsToHide]).toEqual([0, 3]);
  });

  it('tell the version of the built panel, that is another one with another panel', async () => {
    const webDir = await newDir();
    expect(resolveConfig({ mode: 'local', webDir }).build).toBeNull();
    await writeFile(join(webDir, 'index.html'), '<html>one</html>');
    const { build } = resolveConfig({ mode: 'local', webDir });
    expect(build).toMatch(/^[\da-f]{16}$/);
    await writeFile(join(webDir, 'index.html'), '<html>two</html>');
    expect(resolveConfig({ mode: 'local', webDir }).build).not.toBe(build);
    app = await startCloud({ webDir });
    expect(await new Client(app.url).json('GET', `${API}/config`)).toMatchObject({ build: app.config.build });
  });
});
