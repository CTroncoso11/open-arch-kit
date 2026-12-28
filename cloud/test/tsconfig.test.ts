import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

const root = fileURLToPath(new URL('..', import.meta.url));
const TsConfig = z.object({ include: z.array(z.string()) });

describe('tsconfig', () => {
  it('typechecks every folder of the package that holds TypeScript', async () => {
    const { include } = TsConfig.parse(JSON.parse(await readFile(`${root}tsconfig.json`, 'utf8')));
    const folders = (await readdir(root, { withFileTypes: true })).filter((e) => e.isDirectory() && e.name !== 'node_modules');
    const withTs: string[] = [];
    for (const folder of folders) {
      const files = await readdir(`${root}${folder.name}`, { recursive: true });
      if (files.some((f) => f.endsWith('.ts'))) withTs.push(folder.name);
    }
    expect(withTs).toContain('scripts');
    expect(withTs.filter((f) => !include.includes(f))).toEqual([]);
  });
});
