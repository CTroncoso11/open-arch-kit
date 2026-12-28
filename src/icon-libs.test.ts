import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { writeIconLibFixture } from './test-utils/icon-lib-fixture.js';
import {
  iconBody,
  iconIndex,
  iconIndexFile,
  iconManifest,
  iconShardFile,
  nodeIconCatalog,
  useIconLibsDir,
} from 'oak-format/engine/icon-libs.js';

let dir = '';
let emptyDir = '';

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'oak-icons-'));
  writeIconLibFixture(dir);
  emptyDir = mkdtempSync(join(tmpdir(), 'oak-icons-empty-'));
  useIconLibsDir(dir);
});

afterAll(() => {
  useIconLibsDir();
  rmSync(dir, { recursive: true, force: true });
  rmSync(emptyDir, { recursive: true, force: true });
});

describe('Node icon adapter', () => {
  it('builds the manifest from meta.json files sorted by ICON_LIB_IDS', () => {
    const manifest = iconManifest();
    expect(manifest.libs.map((meta) => meta.id)).toEqual(['aws4', 'atlassian']);
    expect(manifest.libs[0]).toMatchObject({ id: 'aws4', label: 'AWS', status: 'ready', count: 2 });
    expect(manifest.libs[1]).toMatchObject({ id: 'atlassian', status: 'blocked', count: 0 });
    expect(manifest.libs[1]?.reason).toContain('Atlassian');
    expect(manifest.libs[1]?.substitutes).toContain('si:jira');
  });

  it('reads and validates index and shard files', () => {
    const indexFile = iconIndexFile('aws4');
    expect(indexFile?.rows.map((row) => row[0])).toEqual(['lambda', 'rds']);
    expect(iconIndex('aws4')?.haystack[0]).toBe('lambda lambda compute serverless compute');
    const shard = iconShardFile('aws4', 0);
    expect(shard?.icons.lambda?.vb).toBe('0 0 24 24');
    expect(iconShardFile('aws4', 1)).toBeUndefined();
    expect(iconShardFile('aws4', -1)).toBeUndefined();
    expect(iconIndexFile('atlassian')).toBeUndefined();
    expect(iconShardFile('atlassian', 0)).toBeUndefined();
    expect(iconIndex('atlassian')).toBeUndefined();
  });

  it('resolves bodies by ref and caches shards', () => {
    expect(iconBody({ lib: 'aws4', key: 'rds' })).toEqual({
      vb: '0 0 24 24',
      body: '<rect id="ix-aws4--rds-r" x="0" y="0" width="24" height="24" fill="#3b48cc"/>',
    });
    expect(iconBody({ lib: 'aws4', key: 'nope' })).toBeUndefined();
    expect(iconBody({ lib: 'atlassian', key: 'jira' })).toBeUndefined();
  });

  it('only accepts own properties of the shard icons', () => {
    const protoDir = mkdtempSync(join(tmpdir(), 'oak-icons-proto-'));
    try {
      mkdirSync(join(protoDir, 'aws4'), { recursive: true });
      const write = (rel: string, data: unknown): void => writeFileSync(join(protoDir, rel), `${JSON.stringify(data)}\n`, 'utf8');
      write('aws4/meta.json', {
        id: 'aws4',
        label: 'AWS',
        status: 'ready',
        count: 2,
        shards: 1,
        categories: ['Compute'],
        version: 'proto-v1',
        skipped: 0,
        licence: {
          holder: 'AWS',
          terms: 'fixture',
          url: 'https://example.com',
          source: 'fixture',
          sourceLicence: 'fixture',
          trademark: 'AWS',
        },
      });
      write('aws4/index.json', {
        lib: 'aws4',
        version: 'proto-v1',
        rows: [
          ['lambda', 'Lambda', 0, 0, 'serverless compute'],
          ['toString', 'To string', 0, 0, 'prototype'],
        ],
      });
      write('aws4/bodies-0.json', {
        lib: 'aws4',
        shard: 0,
        icons: { lambda: { vb: '0 0 24 24', body: '<rect/>' } },
      });
      useIconLibsDir(protoDir);
      expect(iconBody({ lib: 'aws4', key: 'lambda' })).toEqual({ vb: '0 0 24 24', body: '<rect/>' });
      expect(iconBody({ lib: 'aws4', key: 'toString' })).toBeUndefined();
    } finally {
      useIconLibsDir(dir);
      rmSync(protoDir, { recursive: true, force: true });
    }
  });

  it('exposes the lazy node catalog', () => {
    expect(nodeIconCatalog.libs().map((meta) => meta.id)).toEqual(['aws4', 'atlassian']);
    expect(nodeIconCatalog.has('aws4:lambda')).toBe(true);
    expect(nodeIconCatalog.has('aws4:nope')).toBe(false);
    expect(nodeIconCatalog.has('atlassian:jira')).toBe(false);
    expect(nodeIconCatalog.has('si:jira')).toBe(false);
    const hits = nodeIconCatalog.search('base de datos', 10);
    expect(hits.map((hit) => hit.name)).toEqual(['aws4:rds']);
    expect(nodeIconCatalog.search('lambda', 10, 'gcp')).toEqual([]);
  });

  it('useIconLibsDir resets caches and restores the default', () => {
    useIconLibsDir(emptyDir);
    expect(iconManifest().libs).toEqual([]);
    expect(nodeIconCatalog.has('aws4:lambda')).toBe(false);
    expect(iconBody({ lib: 'aws4', key: 'lambda' })).toBeUndefined();
    useIconLibsDir(dir);
    expect(iconManifest().libs).toHaveLength(2);
    useIconLibsDir();
    const restored = iconManifest().libs;
    expect(restored.map((meta) => meta.id)).toContain('aws4');
    expect(restored.find((meta) => meta.id === 'aws4')?.status).toBe('ready');
  });
});
