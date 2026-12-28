import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as simpleIcons from 'simple-icons';
import type { SimpleIcon } from 'simple-icons';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { build, createServer } from 'vite';
import { writeIconLibFixture } from '../../src/test-utils/icon-lib-fixture.ts';
import { speakIn } from '../../src/i18n/request-lang.ts';
import { iconIndex, iconIndexFile, iconManifest, iconShardFile, useIconLibsDir, movedIcons } from 'oak-format/engine/icon-libs.js';
import { searchBrands } from '../../src/icon-search.ts';
import { iconShards } from 'oak-format/engine/icon-shards.js';
import { iconSymbols, resolveIcon } from 'oak-format/engine/icons.js';
import { iconSprite, localStarters, vocab } from '../../src/live-data.ts';
import { BrandIndexSchema, searchBrandIndex } from '../../src/model/icons/brands.ts';
import { ICON_SHARDS, shardOf, type IconShard } from 'oak-format/engine/model/icons/shards.js';
import { WITHHELD_VENDORS } from 'oak-format/engine/model/icons/withheld.js';
import { localTemplates } from '../../src/templates.ts';
import { DIAGRAM_TYPES } from 'oak-format/engine/types.js';
import { ENGINE_ASSETS } from '../../src/test-utils/engine-package.ts';
import { panelData } from './panel-data';

type AssetFile = { hash: string; dataBase: string; files: Map<number, string>; all: Map<string, string> };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const brandNames = (): string[] =>
  Object.values(simpleIcons)
    .filter((value): value is SimpleIcon => isRecord(value) && 'slug' in value && 'path' in value)
    .map((icon) => `si:${icon.slug}`);

const vendorNames = (): string[] =>
  [...Object.keys(JSON.parse(readFileSync(join(ENGINE_ASSETS, 'vendor-icons.json'), 'utf8')) as Record<string, unknown>), ...Object.keys(WITHHELD_VENDORS)].map((key) => `cloud:${key}`);

const libraryNames = (): string[] =>
  iconManifest()
    .libs.filter((meta) => meta.status === 'ready')
    .flatMap((meta) => (iconIndex(meta.id)?.rows ?? []).map((row) => `${meta.id}:${row[0]}`));

async function buildPanel(): Promise<AssetFile> {
  const result = await build({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    publicDir: false,
    logLevel: 'silent',
    plugins: [
      panelData(),
      {
        name: 'oak-test-entry',
        resolveId(id) {
          return id === 'virtual:test-entry' ? '\0virtual:test-entry' : null;
        },
        load(id) {
          return id === '\0virtual:test-entry' ? 'import { DATA_BASE } from "virtual:panel-data"; console.log(DATA_BASE);' : null;
        },
      },
    ],
    build: {
      write: false,
      minify: false,
      rollupOptions: { input: 'virtual:test-entry', output: { format: 'es' } },
    },
  });
  const outputs = Array.isArray(result) ? result : 'output' in result ? [result] : [];
  const files = new Map<number, string>();
  const all = new Map<string, string>();
  let hash = '';
  let dataBase = '';
  for (const output of outputs) {
    for (const item of output.output) {
      if (item.type === 'chunk') {
        const found = /\/data\/[0-9a-f]{12}/.exec(item.code)?.[0];
        if (found) dataBase = found;
      }
      if (item.type !== 'asset') continue;
      const match = /^data\/([0-9a-f]{12})\/(.+)$/.exec(item.fileName);
      if (!match) continue;
      const fileHash = match[1] ?? '';
      const path = match[2] ?? '';
      if (hash && hash !== fileHash) throw new Error(`two hashes in one build: ${hash} and ${fileHash}`);
      hash = fileHash;
      const source = typeof item.source === 'string' ? item.source : Buffer.from(item.source).toString('utf8');
      all.set(path, source);
      const icon = /^icons\/(\d+)\.json$/.exec(path);
      if (icon) files.set(Number(icon[1]), source);
    }
  }
  return { hash, dataBase, files, all };
}

const fixtureDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'oak-panel-data-'));
  writeIconLibFixture(dir);
  return dir;
};

const changeLambdaBody = (dir: string): void => {
  const path = join(dir, 'aws4', 'bodies-0.json');
  const file = JSON.parse(readFileSync(path, 'utf8')) as { icons: Record<string, { vb: string; body: string }> };
  const lambda = file.icons.lambda;
  if (!lambda) throw new Error('fixture has no lambda icon');
  lambda.body = '<path id="ix-aws4--lambda-p" d="M0 0h24v24H0z" fill="#123456"/>';
  writeFileSync(path, `${JSON.stringify(file)}\n`, 'utf8');
};

describe('iconShards', () => {
  let shards: IconShard[];

  beforeAll(() => {
    useIconLibsDir();
    shards = iconShards();
  });

  afterAll(() => {
    useIconLibsDir();
  });

  it('puts every brand, vendor and ready library icon in exactly one file', () => {
    expect(shards).toHaveLength(ICON_SHARDS);
    const seen = new Map<string, number>();
    shards.forEach((shard, index) => {
      for (const [name, entry] of Object.entries(shard)) {
        expect(shardOf(name)).toBe(index);
        expect(seen.has(name)).toBe(false);
        seen.set(name, index);
        expect(entry.icon).toEqual(resolveIcon(name));
        const ids = entry.icon.kind === 'local' ? [] : entry.icon.kind === 'brand' && entry.icon.logo ? [entry.icon.id, entry.icon.logo] : [entry.icon.id];
        expect(Object.keys(entry.symbols)).toEqual(ids);
        for (const id of ids) expect(entry.symbols[id]).toBe(iconSymbols(`<use href="#${id}"/>`));
      }
    });
    const expected = new Set([...brandNames(), ...vendorNames(), ...libraryNames(), ...Object.keys(movedIcons())]);
    for (const name of expected) expect(seen.has(name), name).toBe(true);
    expect(seen.size).toBe(expected.size);
    expect(seen.has('db')).toBe(false);
    expect([...seen.keys()].filter((name) => name.startsWith('atlassian:'))).toEqual([]);
  });

  it('stores an icon of Oak in the place of a logo that it does not carry', () => {
    expect(shards[shardOf('si:vuedotjs')]?.['si:vuedotjs']).toEqual({ icon: { kind: 'local', id: 'i-browser' }, symbols: {} });
    expect(JSON.stringify(shards)).not.toMatch(/s[il]-vuedotjs/);
  });

  it('stores the symbol of si:nestjs', () => {
    const entry = shards[shardOf('si:nestjs')]?.['si:nestjs'];
    expect(entry?.icon.kind).toBe('brand');
    expect(entry?.symbols['si-nestjs']).toBe(iconSymbols('<use href="#si-nestjs"/>'));
    expect(entry?.symbols['si-nestjs']).toContain('<symbol id="si-nestjs"');
  });

  it('stores both symbols of a brand with a colour logo without mixing them', () => {
    const entry = shards[shardOf('si:postgresql')]?.['si:postgresql'];
    const icon = entry?.icon;
    expect(icon?.kind === 'brand' ? icon.logo : undefined).toBe('sl-postgresql');
    expect(Object.keys(entry?.symbols ?? {}).sort()).toEqual(['si-postgresql', 'sl-postgresql']);
    expect(entry?.symbols['si-postgresql']).toBe(iconSymbols('<use href="#si-postgresql"/>'));
    expect(entry?.symbols['sl-postgresql']).toBe(iconSymbols('<use href="#sl-postgresql"/>'));
  });

  it('handles ready libraries and skips blocked ones', () => {
    const dir = fixtureDir();
    useIconLibsDir(dir);
    try {
      const fixtureShards = iconShards();
      const shard = fixtureShards[shardOf('aws4:lambda')]?.['aws4:lambda'];
      expect(shard?.icon).toEqual({ kind: 'lib', id: 'ix-aws4--lambda', ref: { lib: 'aws4', key: 'lambda' } });
      expect(shard?.symbols['ix-aws4--lambda']).toBe(iconSymbols('<use href="#ix-aws4--lambda"/>'));
      const names = fixtureShards.flatMap((entry) => Object.keys(entry));
      expect(names).toContain('aws4:lambda');
      expect(names).toContain('aws4:rds');
      expect(names).not.toContain('atlassian:jira');
    } finally {
      useIconLibsDir();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('panelData', () => {
  it('emits all icon shards under the SHA-256 hash and exports DATA_BASE', async () => {
    const dir = fixtureDir();
    useIconLibsDir(dir);
    try {
      const first = await buildPanel();
      expect(first.hash).toMatch(/^[0-9a-f]{12}$/);
      expect(first.dataBase).toBe(`/data/${first.hash}`);
      expect([...first.files.keys()].sort((a, b) => a - b)).toEqual(Array.from({ length: ICON_SHARDS }, (_, i) => i));
      const shard = JSON.parse(first.files.get(shardOf('aws4:lambda')) ?? '{}') as Record<string, unknown>;
      expect(isRecord(shard['aws4:lambda'])).toBe(true);

      const second = await buildPanel();
      expect(second.hash).toBe(first.hash);
      expect(second.files).toEqual(first.files);

      changeLambdaBody(dir);
      useIconLibsDir(dir);
      const changed = await buildPanel();
      expect(changed.hash).not.toBe(first.hash);
      expect(changed.files.get(shardOf('aws4:lambda'))).not.toBe(first.files.get(shardOf('aws4:lambda')));
    } finally {
      useIconLibsDir();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('serves the same files from memory in development', async () => {
    const dir = fixtureDir();
    useIconLibsDir(dir);
    const server = await createServer({
      configFile: false,
      root: dir,
      publicDir: false,
      logLevel: 'silent',
      appType: 'custom',
      plugins: [panelData()],
      server: { middlewareMode: true, hmr: false },
    });
    const http = createHttpServer(server.middlewares);
    try {
      const loaded: unknown = await server.ssrLoadModule('virtual:panel-data');
      const dataBase = isRecord(loaded) && typeof loaded.DATA_BASE === 'string' ? loaded.DATA_BASE : '';
      expect(dataBase).toMatch(/^\/data\/[0-9a-f]{12}$/);

      await new Promise<void>((resolve, reject) => {
        http.once('error', reject);
        http.listen(0, '127.0.0.1', () => resolve());
      });
      const address = http.address();
      if (address === null || typeof address === 'string') throw new Error('no test port');
      const base = `http://127.0.0.1:${address.port}`;

      const lambda = await fetch(`${base}${dataBase}/icons/${shardOf('aws4:lambda')}.json`);
      expect(lambda.status).toBe(200);
      expect(lambda.headers.get('content-type')).toContain('application/json');
      const body: unknown = await lambda.json();
      expect(isRecord(body) && isRecord(body['aws4:lambda'])).toBe(true);

      const rds = await fetch(`${base}${dataBase}/icons/${shardOf('aws4:rds')}.json`);
      expect(rds.status).toBe(200);
      const rdsBody: unknown = await rds.json();
      expect(isRecord(rdsBody) && isRecord(rdsBody['aws4:rds'])).toBe(true);

      const vocabulary = await fetch(`${base}${dataBase}/vocab/es.json`);
      expect(vocabulary.status).toBe(200);
      expect(vocabulary.headers.get('content-type')).toContain('application/json');
      expect(isRecord(await vocabulary.json())).toBe(true);

      const sprite = await fetch(`${base}${dataBase}/sprite.svg`);
      expect(sprite.status).toBe(200);
      expect(sprite.headers.get('content-type')).toContain('image/svg+xml');
      expect(await sprite.text()).toContain('<svg');

      const missing = await fetch(`${base}${dataBase.replace(/[0-9a-f]{12}$/, '000000000000')}/icons/0.json`);
      expect(missing.status).toBe(404);
    } finally {
      await new Promise<void>((resolve) => http.close(() => resolve()));
      await server.close();
      useIconLibsDir();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('writes vocabulary, templates, starters, sprite and icon libraries equal to the functions of src in both languages', async () => {
    const dir = fixtureDir();
    useIconLibsDir(dir);
    try {
      const built = await buildPanel();

      expect(built.all.get('sprite.svg')).toBe(iconSprite());

      const manifest = iconManifest();
      expect(built.all.get('icon-libs/manifest.json')).toBe(JSON.stringify(manifest));
      for (const meta of manifest.libs) {
        if (meta.status !== 'ready') continue;
        expect(built.all.get(`icon-libs/${meta.id}/index.json`)).toBe(JSON.stringify(iconIndexFile(meta.id)));
        for (let n = 0; n < meta.shards; n++) {
          expect(built.all.get(`icon-libs/${meta.id}/${n}.json`)).toBe(JSON.stringify(iconShardFile(meta.id, n)));
        }
      }

      for (const lang of ['es', 'en'] as const) {
        expect(built.all.get(`vocab/${lang}.json`)).toBe(speakIn(lang, () => JSON.stringify(vocab())));
        expect(built.all.get(`templates/${lang}.json`)).toBe(speakIn(lang, () => JSON.stringify(localTemplates())));
        for (const type of DIAGRAM_TYPES) {
          expect(built.all.get(`starters/${lang}/${type}.json`)).toBe(speakIn(lang, () => JSON.stringify(localStarters()[type])));
        }
      }
    } finally {
      useIconLibsDir();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('finds the same first 30 brands as searchBrands for ten queries', async () => {
    const dir = fixtureDir();
    useIconLibsDir(dir);
    try {
      const built = await buildPanel();
      const text = built.all.get('brands.json');
      if (text === undefined) throw new Error('brands.json was not emitted');
      const index = BrandIndexSchema.parse(JSON.parse(text));
      for (const query of ['firestore', 'aws', 'react', 'github', 'postgres', 'docker', 'google', 'azure', 'node', 'jira']) {
        expect(searchBrandIndex(index, query, 30), query).toEqual(searchBrands(query, 30));
      }
    } finally {
      useIconLibsDir();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
