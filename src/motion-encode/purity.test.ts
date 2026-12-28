import { readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { followImports } from 'oak-format/engine/testing/import-graph.js';
import { ENGINE_ALIASES, ENGINE_SRC } from '../test-utils/engine-package.js';

const DIR = dirname(fileURLToPath(import.meta.url));
const files = readdirSync(DIR)
  .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts') && !name.endsWith('.d.ts'))
  .sort();
const loop = join(ENGINE_SRC, 'motion-encode', 'loop.js');
const report = followImports(
  [...files.map((name) => join(DIR, name)), loop],
  { base: DIR, aliases: ENGINE_ALIASES },
);
const sources = report.modules.map((module) => basename(module));

describe('motion encoders for the browser', () => {
  it('use no Buffer and no Node import', () => {
    expect(files).toEqual(expect.arrayContaining(['gif.ts', 'webm.ts', 'webp.ts']));
    expect(sources).toEqual(expect.arrayContaining(['gif.ts', 'loop.js', 'webm.ts', 'webp.ts']));
    for (const module of report.modules) {
      const source = readFileSync(join(DIR, module), 'utf8');
      expect(source, module).not.toMatch(/\bBuffer\b/);
      expect(source, module).not.toMatch(/\brequire\s*\(/);
    }
    const violations = [
      ...report.node.map((spec) => `imports Node module ${spec}`),
      ...report.packages.filter((pkg) => pkg !== 'gifenc').map((spec) => `imports package ${spec}`),
    ];
    expect(violations).toEqual([]);
  });
});
