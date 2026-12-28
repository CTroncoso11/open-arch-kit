import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { followImports, staticGraph, type ImportGraph } from 'oak-format/engine/testing/import-graph.js';
import { ENGINE_ALIASES, ENGINE_SRC } from '../../src/test-utils/engine-package.ts';

const WEB_SRC = dirname(fileURLToPath(import.meta.url));
const ROOT = join(WEB_SRC, '..', '..');
const ROOT_SRC = join(ROOT, 'src');
const BROWSER_PLATFORM = join(WEB_SRC, 'drawing', 'platform.ts');
const ASSET_STUB = join(WEB_SRC, '..', 'build', 'panel-data.d.ts');
const inRoot = (path: string): string => relative(ROOT, path).replaceAll('\\', '/');
const TEST_FILE = /\.(?:test|spec)\.tsx?$|\.setup\.ts$/;
const SERVER_PACKAGES = ['simple-icons', 'puppeteer-core'];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'test' ? [] : sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !TEST_FILE.test(entry.name) && !entry.name.endsWith('.d.ts') ? [path] : [];
  });
}

function assetAliases(browserPlatform: string): Record<string, string> {
  const aliases: Record<string, string> = {};
  for (const match of readFileSync(browserPlatform, 'utf8').matchAll(/from\s+'([^']*)'/g)) {
    const spec = match[1];
    if (spec && spec.includes('/assets/')) aliases[spec] = ASSET_STUB;
  }
  return aliases;
}

interface WebGraphs {
  web: ImportGraph;
  worker: ImportGraph;
}

function scanWeb(webSrc: string, rootSrc: string): WebGraphs {
  const root = resolve(webSrc, '..', '..');
  const browserPlatform = join(webSrc, 'drawing', 'platform.ts');
  const aliases: Record<string, string> = {
    ...ENGINE_ALIASES,
    'oak-sync': join(rootSrc, 'sync/index.ts'),
    'oak-format/engine/platform/index.js': browserPlatform,
    './platform/index.js': browserPlatform,
    '../platform/index.js': browserPlatform,
    ...assetAliases(browserPlatform),
  };
  return {
    web: followImports(sourceFiles(webSrc), { base: root, aliases }),
    worker: followImports([join(webSrc, 'drawing', 'worker.ts')], { base: root, aliases }),
  };
}

const isForbiddenPackage = (spec: string): boolean =>
  SERVER_PACKAGES.some((pkg) => spec === pkg || spec.startsWith(`${pkg}/`));

function violations({ web, worker }: WebGraphs): string[] {
  const sharedPackages = Object.entries(web.imports)
    .filter(([module]) => module.startsWith('src/') || module.startsWith(`${inRoot(ENGINE_SRC)}/`))
    .flatMap(([module, { packages }]) => packages.filter(isForbiddenPackage).map((pkg) => `${module} imports ${pkg}`));
  const workerPackages = worker.packages.filter(isForbiddenPackage).map((pkg) => `worker imports ${pkg}`);
  const node = [
    ...web.node.map((spec) => `web imports ${spec}`),
    ...worker.node.map((spec) => `worker imports ${spec}`),
  ];
  return [...new Set([...node, ...sharedPackages, ...workerPackages])];
}

describe('web bundle', () => {
  const actual = scanWeb(WEB_SRC, ROOT_SRC);

  it('reaches no Node module through any value import of the web sources or the worker graph', () => {
    expect(actual.web.modules).toContain('web/src/drawing/run-job.ts');
    expect(actual.worker.modules).toContain('web/src/drawing/worker.ts');
    expect(actual.worker.modules).toContain('web/src/drawing/run-job.ts');
    expect(actual.worker.modules).toContain('web/src/drawing/platform.ts');
    expect(actual.worker.modules).toContain(inRoot(join(ENGINE_SRC, 'theme.js')));
    expect(actual.worker.modules).not.toContain(inRoot(join(ENGINE_SRC, 'platform', 'node.js')));
    expect(violations(actual)).toEqual([]);
  });

  it('reports node: and bare package imports in a copy of a worker source inside a fixture', () => {
    const dir = mkdtempSync(join(tmpdir(), 'oak-node-free-'));
    try {
      const webSrc = join(dir, 'web', 'src');
      const rootSrc = join(dir, 'src');
      mkdirSync(join(webSrc, 'drawing'), { recursive: true });
      mkdirSync(rootSrc, { recursive: true });
      writeFileSync(join(webSrc, 'drawing', 'platform.ts'), "import 'simple-icons';\nexport const platform = {};\n");
      writeFileSync(
        join(webSrc, 'drawing', 'worker.ts'),
        "import { platform } from './platform';\nimport { runJob } from './run-job';\nconsole.log(platform, runJob);\n",
      );
      writeFileSync(
        join(webSrc, 'drawing', 'run-job.ts'),
        "import 'node:fs';\nimport { readFileSync } from 'fs';\nexport const runJob = () => readFileSync;\n",
      );
      const fixture = scanWeb(webSrc, rootSrc);
      expect(fixture.web.node).toEqual(['fs', 'node:fs']);
      expect(fixture.worker.node).toEqual(['fs', 'node:fs']);
      expect(violations(fixture)).toEqual(
        expect.arrayContaining(['web imports node:fs', 'web imports fs', 'worker imports node:fs', 'worker imports fs', 'worker imports simple-icons']),
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('checks the browser platform in place of the Node one', () => {
    const browser = relative(ROOT_SRC, BROWSER_PLATFORM).replaceAll('\\', '/');
    const aliases = {
      ...ENGINE_ALIASES,
      ...assetAliases(BROWSER_PLATFORM),
      'oak-format/engine/platform/index.js': BROWSER_PLATFORM,
      './platform/index.js': BROWSER_PLATFORM,
      '../platform/index.js': BROWSER_PLATFORM,
    };
    const theme = staticGraph(join(ENGINE_SRC, 'theme.js'), { base: ROOT_SRC, aliases });
    const inSrc = (path: string): string => relative(ROOT_SRC, join(ENGINE_SRC, path)).replaceAll('\\', '/');
    expect(theme.modules).toContain(browser);
    expect(theme.modules).not.toContain(inSrc('platform/index.js'));
    expect(theme.modules).not.toContain(inSrc('platform/node.js'));
    expect(theme.node).toEqual([]);
    const platform = staticGraph(BROWSER_PLATFORM, { base: ROOT_SRC, aliases });
    expect(platform.node).toEqual([]);
    expect(platform.packages.filter(isForbiddenPackage)).toEqual([]);
  });
});
