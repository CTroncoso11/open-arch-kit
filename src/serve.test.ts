import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cloudInstallCommand, missingCloudDeps } from './serve.js';

let dir = '';
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = '';
});

describe('serve', () => {
  it('names the exact install command when cloud/ has no dependencies', async () => {
    dir = await mkdtemp(join(tmpdir(), 'oak-serve-'));
    expect(missingCloudDeps(dir)).toContain(cloudInstallCommand(dir));
    expect(cloudInstallCommand(dir)).toBe(`npm --prefix "${dir}" install`);
    await mkdir(join(dir, 'node_modules', 'tsx'), { recursive: true });
    expect(missingCloudDeps(dir)).toBeUndefined();
  });
});
