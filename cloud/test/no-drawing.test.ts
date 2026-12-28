import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { followImports } from 'oak-format/engine/testing/import-graph.js';
import { ENGINE_ALIASES } from '../../src/test-utils/engine-package.js';

const ROOT = resolve(import.meta.dirname, '..', '..');
const DRAWING = [
  /^node_modules\/oak-format\/lib\/src\/(?:(?:render|size|platform)\/(?!root\.js$)|(?:icons|page|svg|theme)\.js$)/,
  /^src\/(live|browser|api|draw-source)\.ts$/,
];

it('starting the server loads no code that draws', () => {
  const { modules, packages } = followImports([resolve(ROOT, 'cloud/src/main.ts')], { base: ROOT, aliases: ENGINE_ALIASES });
  expect(modules).toContain('cloud/src/sync/room.ts');
  expect(modules).toContain('node_modules/oak-format/lib/src/dsl/index.js');
  expect(modules.filter((module) => DRAWING.some((pattern) => pattern.test(module)))).toEqual([]);
  expect(packages.filter((name) => /^(@openedges|puppeteer|simple-icons)/.test(name))).toEqual([]);
});

it('a process that works for an app of the internet loads no reader of repositories or databases, and no browser', () => {
  const { modules, packages } = followImports([resolve(ROOT, 'cloud/src/mcp/worker.ts')], { base: ROOT, aliases: ENGINE_ALIASES, dynamic: false });
  expect(modules).toContain('src/mcp/remote.ts');
  expect(modules.filter((module) => /^(cloud\/src\/(?!mcp\/)|src\/(link|discover)\/|src\/(api|browser|live|live-assist|live-files|mcp)\.ts$|src\/mcp\/(look|server|target|tools-(live|link|render))\.ts$)/.test(module))).toEqual([]);
  expect(packages.filter((name) => /^(puppeteer|pg$|postgres|drizzle|@electric-sql|.*tree-sitter|@nestjs|fastify)/.test(name))).toEqual([]);
});
