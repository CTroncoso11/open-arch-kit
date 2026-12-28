import { describe, expect, it } from 'vitest';
import { discoverFiles, formatDiscovery, toArchSpec, visibleParts, type Discovery, type SourceFile } from './index.js';

const repo = (files: Record<string, string | object>): SourceFile[] =>
  Object.entries(files).map(([path, content]) => ({ path, content: typeof content === 'string' ? content : JSON.stringify(content, null, 2) }));

const part = (d: Discovery, source: string) => d.parts.find((p) => p.source === source);
const linkPairs = (d: Discovery): string[] => d.links.map((l) => `${l.from}>${l.to}:${l.label}`);
const lineOf = (text: string, needle: string): number => text.split('\n').findIndex((l) => l.includes(needle)) + 1;

describe('discoverFiles: one TypeScript package', async () => {
  const d = await discoverFiles(
    repo({
      'package.json': { name: 'kit', bin: { kit: 'dist/cli.js' }, devDependencies: { typescript: '^5' } },
      'tsconfig.json': '{}',
      'src/cli.ts': "import { render } from './render/index.js';\nrender();\n",
      'src/render/index.ts': "import { parse } from '../dsl/parser.js';\nexport const render = () => parse();\n",
      'src/render/arch.ts': 'export const arch = 1;\n',
      'src/dsl/parser.ts': 'export function parse(): void {}\n',
      'src/dsl/parser.test.ts': "import { render } from '../render/index.js';\n",
      'src/dsl/fixtures/sample.ts': "import { render } from '../../render/index.js';\n",
    }),
  );

  it('expands the source root into modules plus a root part for loose files', async () => {
    expect(d.name).toBe('kit');
    expect(d.parts.map((p) => [p.id, p.source, p.kind, p.tech, p.files, p.group])).toEqual([
      ['src', 'src', 'app', 'typescript', 1, 'kit'],
      ['src-dsl', 'src/dsl', 'module', 'typescript', 1, 'kit'],
      ['src-render', 'src/render', 'module', 'typescript', 2, 'kit'],
    ]);
    expect(part(d, 'src')?.title).toBe('kit (raíz)');
    expect(part(d, 'src/render')?.title).toBe('render');
  });

  it('resolves relative imports, mapping .js to .ts, and skips tests and fixtures', async () => {
    expect(linkPairs(d)).toEqual(['src>src-render:imports', 'src-render>src-dsl:imports']);
    expect(d.links[1]?.evidence).toEqual([{ file: 'src/render/index.ts', line: 1, text: "import { parse } from '../dsl/parser.js';" }]);
  });

  it('keeps one part per package with depth "packages"', async () => {
    const flat = await discoverFiles(repo({ 'package.json': { name: '@scope/kit' }, 'src/a/x.ts': '', 'src/b/y.ts': '' }), { depth: 'packages' });
    expect(flat.parts.map((p) => [p.id, p.source, p.title, p.kind, p.files])).toEqual([['scope-kit', '.', 'kit', 'library', 2]]);
  });
});

describe('discoverFiles: npm workspaces monorepo', async () => {
  const files = repo({
    'package.json': { name: 'acme', private: true, workspaces: ['apps/*', 'packages/*'] },
    'apps/api/package.json': { name: '@acme/api', scripts: { start: 'node dist/main.js' }, dependencies: { '@nestjs/core': '^10', pg: '^8', ioredis: '^5' } },
    'apps/api/src/main.ts': "import { NestFactory } from '@nestjs/core';\nimport { Pool } from 'pg';\n",
    'apps/api/src/cache.ts': "import Redis from 'ioredis';\n",
    'apps/web/package.json': { name: '@acme/web', scripts: { dev: 'vite' }, dependencies: { react: '^18', '@acme/ui': '*' } },
    'apps/web/src/App.tsx': "import React from 'react';\nimport { Button } from '@acme/ui';\n",
    'packages/ui/package.json': { name: '@acme/ui', peerDependencies: { react: '^18' } },
    'packages/ui/src/index.tsx': "import React from 'react';\nexport const Button = () => null;\n",
  });
  const d = await discoverFiles(files);

  it('finds apps, libraries and services; the workspace root is not a part', async () => {
    expect(d.name).toBe('acme');
    expect(d.parts.map((p) => [p.id, p.title, p.kind, p.tech, p.group])).toEqual([
      ['apps-api', 'api', 'app', 'nestjs', undefined],
      ['apps-web', 'web', 'app', 'react', undefined],
      ['dep-postgres', 'PostgreSQL', 'store', 'postgres', 'external'],
      ['dep-redis', 'Redis', 'store', 'redis', 'external'],
      ['packages-ui', 'ui', 'library', 'react', undefined],
    ]);
  });

  it('links workspace imports and service usage with evidence', async () => {
    expect(linkPairs(d)).toEqual(['apps-api>dep-postgres:uses', 'apps-api>dep-redis:uses', 'apps-web>packages-ui:imports']);
    expect(d.links[0]?.evidence[0]).toEqual({ file: 'apps/api/src/main.ts', line: 2, text: "import { Pool } from 'pg';" });
    expect(part(d, 'dep:postgres')?.evidence.map((e) => e.file)).toEqual(['apps/api/package.json', 'apps/api/src/main.ts']);
  });

  it('links a declared service dependency even when no file imports it', async () => {
    const declared = await discoverFiles(repo({ 'package.json': { name: 'svc', dependencies: { kafkajs: '^2' } }, 'index.js': 'console.log(1);\n' }));
    expect(linkPairs(declared)).toEqual(['svc>dep-kafka:uses']);
    expect(part(declared, 'dep:kafka')?.kind).toBe('queue');
  });

  it('is deterministic whatever the input order and path separators', async () => {
    const shuffled = [...files].reverse().map((f) => ({ ...f, path: f.path.replace(/\//g, '\\') }));
    expect(await discoverFiles(shuffled)).toEqual(d);
  });
});

describe('discoverFiles: docker-compose', async () => {
  const compose = [
    'services:',
    '  api:',
    '    build: ./api',
    '    depends_on:',
    '      - db',
    '      - cache',
    '  worker:',
    '    build:',
    '      context: ./worker',
    '    depends_on:',
    '      db:',
    '        condition: service_healthy',
    '  db:',
    '    image: postgres:16 # main store',
    '  cache:',
    '    image: "redis:7-alpine"',
    '  proxy:',
    '    image: nginx',
    '',
  ].join('\n');
  const d = await discoverFiles(
    repo({
      'docker-compose.yml': compose,
      'api/package.json': { name: 'api' },
      'api/index.js': 'console.log(1);\n',
      'worker/package.json': { name: 'worker' },
      'worker/index.js': 'console.log(2);\n',
    }),
  );

  it('maps build contexts to packages (as apps) and data images to services', async () => {
    expect(d.parts.map((p) => [p.id, p.kind])).toEqual([
      ['api', 'app'],
      ['dep-postgres', 'store'],
      ['dep-redis', 'store'],
      ['worker', 'app'],
    ]);
    expect(part(d, 'dep:postgres')?.evidence[0]).toEqual({ file: 'docker-compose.yml', line: 14, text: 'image: postgres:16 # main store' });
  });

  it('turns depends_on (list and map forms) into links', async () => {
    expect(linkPairs(d)).toEqual(['api>dep-postgres:depends on', 'api>dep-redis:depends on', 'worker>dep-postgres:depends on']);
    expect(d.links.find((l) => l.from === 'worker')?.evidence[0]?.line).toBe(lineOf(compose, '      db:'));
  });
});

describe('discoverFiles: Python and Go', async () => {
  it('reads a Python package, its local imports and its database driver', async () => {
    const d = await discoverFiles(
      repo({
        'py/pyproject.toml': '[project]\nname = "billing"\ndependencies = [\n  "fastapi>=0.1",\n  "psycopg2-binary",\n]\n',
        'py/billing/__init__.py': '',
        'py/billing/db.py': '"""Database.\nimport redis\n"""\n# import pika\nimport psycopg2\n',
        'py/reports/main.py': 'from billing.db import connect\nimport os, json\n',
        'py/reports/test_main.py': 'import pika\n',
      }),
    );
    expect(d.parts.map((p) => [p.id, p.kind, p.tech, p.group])).toEqual([
      ['dep-postgres', 'store', 'postgres', 'external'],
      ['py-billing', 'module', 'python', 'billing'],
      ['py-reports', 'module', 'python', 'billing'],
    ]);
    expect(linkPairs(d)).toEqual(['py-billing>dep-postgres:uses', 'py-reports>py-billing:imports']);
    expect((await discoverFiles(repo({ 'py/pyproject.toml': '[project]\nname = "billing"\ndependencies = ["fastapi"]\n', 'py/app.py': '' }))).parts[0]).toMatchObject({
      kind: 'app',
      tech: 'fastapi',
    });
  });

  it('reads a Go module: package main makes it an app, module imports become links', async () => {
    const files = repo({
      'svc/go.mod': 'module github.com/acme/svc\n\ngo 1.22\n\nrequire (\n\tgithub.com/jackc/pgx/v5 v5.5.0\n)\n',
      'svc/cmd/server/main.go': 'package main\n\nimport (\n\t"fmt"\n\t"github.com/acme/svc/internal/store"\n)\n',
      'svc/internal/store/store.go': 'package store\n\nimport "github.com/jackc/pgx/v5"\n',
      'svc/internal/store/store_test.go': 'package store\n\nimport "github.com/acme/svc/cmd/server"\n',
    });
    const d = await discoverFiles(files);
    expect(linkPairs(d)).toEqual(['svc-cmd>svc-internal:imports', 'svc-internal>dep-postgres:uses']);
    expect(d.links[0]?.evidence[0]).toMatchObject({ file: 'svc/cmd/server/main.go', line: 5 });
    expect((await discoverFiles(files, { depth: 'packages' })).parts.find((p) => p.source === 'svc')).toMatchObject({ kind: 'app', tech: 'go', title: 'svc' });
  });
});

describe('discoverFiles: what does not count as an import', async () => {
  it('ignores comments, strings and template literals', async () => {
    const d = await discoverFiles(
      repo({
        'package.json': { name: 'x' },
        'src/a/index.ts': [
          "// import { b } from '../b/index.js';",
          "/* import '../c/index.js';",
          "   require('../c/index.js') */",
          'const s = "import x from \'../b/index.js\'";',
          "const t = `require('../c/index.js')`;",
          'const doc = `',
          "import { b } from '../b/index.js';",
          '`;',
          "export const msg = 'from \"pg\"';",
          "import { real } from '../d/index.js';",
          "const lazy = () => import('../e/index.js');",
        ].join('\n'),
        'src/b/index.ts': 'export const b = 1;\n',
        'src/c/index.ts': 'export const c = 1;\n',
        'src/d/index.ts': 'export const real = 1;\n',
        'src/e/index.ts': 'export const e = 1;\n',
      }),
    );
    expect(linkPairs(d)).toEqual(['src-a>src-d:imports', 'src-a>src-e:imports']);
    expect(d.links.map((l) => l.evidence[0]?.line)).toEqual([10, 11]);
  });
});

describe('discoverFiles: tsconfig paths', async () => {
  it('resolves "@/*" and exact aliases (tsconfig with comments and trailing commas)', async () => {
    const d = await discoverFiles(
      repo({
        'package.json': { name: 'app' },
        'tsconfig.json': '{\n  // aliases\n  "compilerOptions": { "baseUrl": ".", "paths": { "@/*": ["src/*"], "@lib": ["src/lib/index.ts"], }, },\n}\n',
        'src/main.ts': "import { x } from '@/features/x';\nimport { l } from '@lib';\n",
        'src/features/x.ts': 'export const x = 1;\n',
        'src/lib/index.ts': 'export const l = 1;\n',
      }),
    );
    expect(linkPairs(d)).toEqual(['src>src-features:imports', 'src>src-lib:imports']);
  });
});

describe('discoverFiles: ids and size', async () => {
  it('de-duplicates ids deterministically', async () => {
    const d = await discoverFiles(
      repo({ 'a-b/package.json': { name: 'one' }, 'a-b/index.js': '', 'a/b/package.json': { name: 'two' }, 'a/b/index.js': '' }),
      { depth: 'packages', name: 'r' },
    );
    expect(d.parts.map((p) => [p.source, p.id])).toEqual([
      ['a-b', 'a-b'],
      ['a/b', 'a-b-2'],
    ]);
  });

  const modules = (n: number): Promise<Discovery> =>
    discoverFiles(
      repo({
        'package.json': { name: 'big' },
        ...Object.fromEntries(Array.from({ length: n }, (_, i) => [`src/m${i}/index.ts`, i === 0 ? "import '../m1/index.js';\n" : ''])),
      }),
    );

  it('hides unlinked libraries and modules only above 40 parts', async () => {
    expect(visibleParts(await modules(40))).toHaveLength(40);
    const big = await modules(45);
    expect(visibleParts(big).map((p) => p.id)).toEqual(['src-m0', 'src-m1']);
    expect(toArchSpec(big).zones?.[0]?.nodes?.map((n) => n.id)).toEqual(['src-m0', 'src-m1']);
    expect(formatDiscovery(big)).toContain('Se ocultan 43 piezas sin conexiones');
  });

  it('caps the files read and says so', async () => {
    const d = await discoverFiles(repo({ 'package.json': { name: 'cap' }, 'a.js': '', 'b.js': '', 'c.js': '' }), { maxFiles: 2 });
    expect(d).toMatchObject({ scanned: 2, truncated: true });
    expect(formatDiscovery(d)).toBe(
      'cap: 1 pieza (1 librería), 0 conexiones, 2 archivos leídos.\nAviso: se alcanzó el límite de archivos; el mapa puede estar incompleto (usa maxFiles para leer más).',
    );
  });
});
