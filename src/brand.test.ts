import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { defaultDataDir, defaultDiscoveryFile, productPath } from './brand.js';
import { discoveryFile } from './canvas.js';

let dir = '';
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oak-brand-'));
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

describe('product name', () => {
  it('publishes the package and its command as open-arch-kit', () => {
    const PackageSchema = z.object({ name: z.string(), bin: z.record(z.string(), z.string()) });
    const pkg = PackageSchema.parse(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')));
    expect(pkg.name).toBe('open-arch-kit');
    expect(pkg.bin).toEqual({ 'open-arch-kit': 'dist/cli.js' });
  });
});

describe('data folders after the rename', () => {
  it('uses .open-arch-kit-data when there is no folder yet, or when both exist', async () => {
    expect(defaultDataDir(dir)).toBe(join(dir, '.open-arch-kit-data'));
    await mkdir(join(dir, '.diagram-kit-data'));
    await mkdir(join(dir, '.open-arch-kit-data'));
    expect(defaultDataDir(dir)).toBe(join(dir, '.open-arch-kit-data'));
  });

  it('keeps the old .diagram-kit-data when only that exists', async () => {
    await mkdir(join(dir, '.diagram-kit-data'));
    expect(defaultDataDir(dir)).toBe(join(dir, '.diagram-kit-data'));
  });

  it('resolves the connector folder the same way', async () => {
    expect(productPath(dir)).toBe(join(dir, '.open-arch-kit'));
    await mkdir(join(dir, '.diagram-kit'));
    expect(productPath(dir)).toBe(join(dir, '.diagram-kit'));
  });
});

describe('live discovery file', () => {
  it('announces in open-arch-kit-live.json', () => {
    expect(defaultDiscoveryFile(dir)).toBe(join(dir, 'open-arch-kit-live.json'));
  });

  it('OPEN_ARCH_KIT_LIVE_FILE names another file', () => {
    vi.stubEnv('OPEN_ARCH_KIT_LIVE_FILE', join(dir, 'new.json'));
    expect(discoveryFile()).toBe(join(dir, 'new.json'));
  });
});
