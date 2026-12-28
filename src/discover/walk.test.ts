import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { discover, discoverFiles, readRepo } from './index.js';
import { isProductionSource, isSchemaFile, listRepoFiles } from './walk.js';

const root = mkdtempSync(join(tmpdir(), 'oak-discover-'));
const eco = mkdtempSync(join(tmpdir(), 'oak-discover-eco-'));
const putIn = (base: string, rel: string, content: string | Buffer): void => {
  const abs = join(base, ...rel.split('/'));
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, content);
};
const put = (rel: string, content: string | Buffer): void => putIn(root, rel, content);

put('package.json', JSON.stringify({ name: 'walked' }));
put('package-lock.json', '{}');
put('README.md', '# hi');
put('src/a.ts', "import { b } from './deep/b.js';\n");
put('src/deep/b.ts', 'export const b = 1;\n');
put('src/big.ts', `export const big = '${'x'.repeat(300 * 1024)}';\n`);
put('src/blob.js', Buffer.from([0x63, 0x6f, 0x00, 0x6e, 0x73]));
for (const skipped of ['node_modules/x/index.js', '.git/hooks/a.js', 'dist/a.js', 'coverage/c.js', '.venv/lib/x.py', 'tmp/t.ts', '.hidden.js']) put(skipped, '');

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
  rmSync(eco, { recursive: true, force: true });
});

describe('isProductionSource', () => {
  it.each([
    ['web/src/spec/graph.ts', true],
    ['src/render/arch.ts', true],
    ['src/render/arch.test.ts', false],
    ['src/a.spec.tsx', false],
    ['spec/models/user_spec.rb', false],
    ['tests/helpers.ts', false],
    ['src/__mocks__/fs.ts', false],
    ['pkg/handler_test.go', false],
    ['src/types/globals.d.ts', false],
    ['src/Api.Tests/OrderTests.cs', false],
    ['src/Api.IntegrationTests/Setup.cs', false],
    ['spec/rails_helper.rb', false],
    ['src/Api/Program.cs', true],
    ['crates/core/src/lib.rs', true],
  ])('%s → %s', (path, expected) => {
    expect(isProductionSource(path)).toBe(expected);
  });
});

describe('readRepo', () => {
  it('reads code and manifests with POSIX paths, skipping ignored folders, lockfiles, big and binary files', async () => {
    const { files, truncated } = await readRepo(root);
    expect(files.map((f) => f.path)).toEqual(['package.json', 'src/a.ts', 'src/deep/b.ts']);
    expect(truncated).toBe(false);
    expect(files.find((f) => f.path === 'src/deep/b.ts')?.content).toBe('export const b = 1;\n');
  });

  it('keeps manifests first when maxFiles cuts the list', async () => {
    const { files, truncated } = await readRepo(root, { maxFiles: 2 });
    expect(files.map((f) => f.path)).toEqual(['package.json', 'src/a.ts']);
    expect(truncated).toBe(true);
  });

  it('feeds discover, which names the map after the package', async () => {
    const d = await discover(root, { maxFiles: 2 });
    expect(d).toMatchObject({ name: 'walked', scanned: 2, truncated: true });
  });
});

describe('listRepoFiles', () => {
  it('lists .prisma and .sql files with the same skips as readRepo, leaving out test folders', async () => {
    const schemas = mkdtempSync(join(tmpdir(), 'oak-discover-schema-'));
    try {
      const files = ['prisma/schema.prisma', 'db/migrations/001_init.SQL', 'test/seed.sql', 'src/a.test.sql', 'node_modules/x/s.prisma', 'dist/s.sql', '.cache/s.sql', 'src/a.ts'];
      for (const f of files) putIn(schemas, f, '');
      expect(await listRepoFiles(schemas, isSchemaFile)).toEqual(['db/migrations/001_init.SQL', 'prisma/schema.prisma']);
    } finally {
      rmSync(schemas, { recursive: true, force: true });
    }
  });
});

describe('readRepo: other ecosystems', () => {
  it('reads .NET, Ruby, PHP and Rust manifests and sources, and skips bin/obj only next to a project file', async () => {
    const files = ['Acme.sln', 'Api/Api.csproj', 'Api/Program.cs', 'Api/bin/Debug/Gen.cs', 'Api/obj/Gen.cs', 'tool/bin/cli.js', 'Gemfile', 'app/a.rb', 'composer.json', 'src/A.php', 'Cargo.toml', 'src/main.rs', 'K.kt'];
    for (const f of files) putIn(eco, f, '');
    const { files: read } = await readRepo(eco);
    expect(read.map((f) => f.path)).toEqual(['Acme.sln', 'Api/Api.csproj', 'Api/Program.cs', 'Cargo.toml', 'Gemfile', 'K.kt', 'app/a.rb', 'composer.json', 'src/A.php', 'src/main.rs', 'tool/bin/cli.js']);
  });
});

describe('discover on open-arch-kit itself', () => {
  const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

  it('finds the main modules and links with evidence that points to real import lines', async () => {
    const src = await readRepo(join(repoRoot, 'src'));
    const manifest = { path: 'package.json', content: readFileSync(join(repoRoot, 'package.json'), 'utf8') };
    const d = await discoverFiles([manifest, ...src.files.map((f) => ({ ...f, path: `src/${f.path}` }))]);
    const sources = d.parts.map((p) => p.source);
    expect(sources).toEqual(expect.arrayContaining(['src/render', 'src/commands', 'src/convert']));
    const convert = d.parts.find((p) => p.source === 'src/convert');
    const link = d.links.find((l) => l.from === convert?.id);
    const ev = link?.evidence[0];
    expect(ev).toBeDefined();
    if (!ev) return;
    const line = readFileSync(join(repoRoot, ev.file), 'utf8').split(/\r?\n/)[ev.line - 1] ?? '';
    expect(line).toMatch(/\b(?:import|export)\b/);
    expect(line.trim().replace(/\s+/g, ' ')).toContain(ev.text.replace(/…$/, ''));
  }, 60_000);
});
