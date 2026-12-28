import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { staticGraph } from 'oak-format/engine/testing/import-graph.js';
import { ENGINE_ALIASES, ENGINE_SRC } from './test-utils/engine-package.js';

const SRC = dirname(fileURLToPath(import.meta.url));
const ALLOWED_PACKAGES = new Set(['zod', 'yjs', 'lib0']);
const ROOTS = [
  { dir: SRC, ext: '.ts' },
  { dir: ENGINE_SRC, ext: '.js' },
] as const;

/** Core entry points the web bundles as values. Extend when a wave adds a Node-free module. */
const CORE_ENTRIES = [
  'model/index.ts',
  'commands/index.ts',
  'render/boxes.ts',
  'render/page.ts',
  'stacking.ts',
  'gesture.ts',
  'geometry-rotation.ts',
  'gesture-agent.ts',
  'sync/index.ts',
  'sync/proposal.ts',
  'specs/font-size.ts',
  'specs/look.ts',
  'render/text-style.ts',
  'render/text-fit.ts',
  'render/markers.ts',
  'render/shape-geometry.ts',
  'agent-identity.ts',
  'cloud-api.ts',
];
const FOLDER_DIRS = ['model', 'model/catalog', 'model/edit', 'model/icons', 'model/look', 'commands', 'render/geometry', 'convert/to-sql', 'discover/db'];

const core = CORE_ENTRIES.map((entry) => {
  for (const { dir, ext } of ROOTS) {
    const path = join(dir, ext === '.ts' ? entry : entry.replace(/\.ts$/, ext));
    if (existsSync(path)) return { label: entry, path };
  }
  throw new Error(`Missing node-free entry: ${entry}`);
});
const folders = ROOTS.flatMap(({ dir, ext }) =>
  FOLDER_DIRS.flatMap((folder) => {
    const path = join(dir, folder);
    if (!existsSync(path)) return [];
    return readdirSync(path)
      .filter((name) => name.endsWith(ext) && !name.endsWith(`.test${ext}`))
      .map((name) => {
        const entry = `${folder}/${name}`;
        return { label: dir === SRC ? entry : `oak-format/engine/${entry.replace(/\.js$/, '.ts')}`, path: join(path, name) };
      });
  }),
);
const entries = [...new Map([...core, ...folders].map((entry) => [entry.path, entry])).values()];

describe('Node-free core', () => {
  it('has at least one entry point to check', () => {
    expect(entries.length).toBeGreaterThan(0);
  });

  it.each(entries)('$label reaches no Node module and only allowed packages', ({ path }) => {
    const { node, packages } = staticGraph(path, { base: SRC, aliases: ENGINE_ALIASES });
    expect(node).toEqual([]);
    expect(packages.filter((pkg) => !ALLOWED_PACKAGES.has(pkg))).toEqual([]);
  });
});
