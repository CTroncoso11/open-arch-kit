import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { followImports } from 'oak-format/engine/testing/import-graph.js';
import { ENGINE_ALIASES, ENGINE_SRC } from './test-utils/engine-package.js';

const SRC = dirname(fileURLToPath(import.meta.url));

/** The entry points that read and convert for the editor; loading them must pull in no Node module. */
const ENTRIES = [
  'convert/index.ts',
  'source.ts',
  'read-source.ts',
  'live-pages.ts',
  'draw-source.ts',
  'draw-preview.ts',
  'convert-to.ts',
  'export-options.ts',
  'doc-text.ts',
] as const;

const SEAM = join(ENGINE_SRC, 'platform', 'index.js');
const report = followImports(
  ENTRIES.map((entry) => join(SRC, entry)),
  { base: SRC, aliases: ENGINE_ALIASES, stop: new Set([SEAM]) },
);
const violations = Object.entries(report.imports).flatMap(([module, { node, packages }]) => [
  ...node.map((spec) => `${module} imports ${spec}`),
  ...packages.filter((pkg) => pkg === 'simple-icons').map((spec) => `${module} imports ${spec}`),
]);

describe('reading and converting stay free of Node', () => {
  it('reaches the platform seam and stops there', () => {
    expect(report.modules).toContain(relative(SRC, SEAM).replaceAll('\\', '/'));
    expect(report.modules.some((module) => module.endsWith('/platform/node.js'))).toBe(false);
  });

  it('imports no Node module or simple-icons outside the seam', () => {
    expect(violations).toEqual([]);
  });
});
