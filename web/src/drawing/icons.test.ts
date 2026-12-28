import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as simpleIcons from 'simple-icons';
import type { SimpleIcon } from 'simple-icons';
import { describe, expect, it, vi } from 'vitest';
import type { IconEntry, IconShard } from 'oak-format/engine/model/icons/shards.js';
import { shardOf } from 'oak-format/engine/model/icons/shards.js';
import { iconStore } from 'oak-format/engine/icon-reader.js';
import { ENGINE_ASSETS, ENGINE_ICONS } from '../../../src/test-utils/engine-package.ts';

function brandEntry(slug: string): IconEntry {
  return {
    icon: { kind: 'brand', id: `si-${slug}`, hex: '#000000', path: 'M0 0', title: slug },
    symbols: { [`si-${slug}`]: `<symbol id="si-${slug}"/>` },
  };
}

function libEntry(lib: 'aws4', key: string): IconEntry {
  return {
    icon: { kind: 'lib', id: `ix-${lib}--${key}`, ref: { lib, key } },
    symbols: { [`ix-${lib}--${key}`]: `<symbol id="ix-${lib}--${key}"/>` },
  };
}

function pairInSameShard(first = 'si:first'): [string, string] {
  const shard = shardOf(first);
  for (let i = 0; i < 1000; i++) {
    const other = `si:other-${i}`;
    if (shardOf(other) === shard) return [first, other];
  }
  throw new Error('No two names in the same shard');
}

function nameInOtherShard(first: string): string {
  const shard = shardOf(first);
  for (let i = 0; i < 1000; i++) {
    const other = `si:other-${i}`;
    if (shardOf(other) !== shard) return other;
  }
  throw new Error('No name in another shard');
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'));
}

describe('iconStore', () => {
  it('returns undefined and keeps an unknown name pending without loading', () => {
    const load = vi.fn(async (_shard: number): Promise<IconShard> => ({}));
    const store = iconStore(load);
    expect(store.resolve('si:unknown')).toBeUndefined();
    expect(store.pending()).toEqual(['si:unknown']);
    expect(load).not.toHaveBeenCalled();
  });

  it('resolves a name and its symbol after loading its file', async () => {
    const name = 'si:foo';
    const entry = brandEntry('foo');
    const load = vi.fn(async (shard: number): Promise<IconShard> => {
      expect(shard).toBe(shardOf(name));
      return { [name]: entry };
    });
    const store = iconStore(load);
    expect(store.symbol('si-foo')).toBeUndefined();
    expect(store.resolve(name)).toBeUndefined();
    expect(store.pending()).toEqual([name]);
    await store.loadPending();
    expect(store.resolve(name)).toEqual(entry.icon);
    expect(store.symbol('si-foo')).toBe('<symbol id="si-foo"/>');
    expect(store.pending()).toEqual([]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('finds symbols of every loaded entry', async () => {
    const brand = brandEntry('foo');
    const lib = libEntry('aws4', 'lambda');
    const shards: Record<number, IconShard> = {
      [shardOf('si:foo')]: { 'si:foo': brand },
      [shardOf('aws4:lambda')]: { 'aws4:lambda': lib },
    };
    const store = iconStore(async (shard) => shards[shard] ?? {});
    expect(store.resolve('si:foo')).toBeUndefined();
    expect(store.resolve('aws4:lambda')).toBeUndefined();
    await store.loadPending();
    expect(store.symbol('si-foo')).toBe('<symbol id="si-foo"/>');
    expect(store.symbol('ix-aws4--lambda')).toBe('<symbol id="ix-aws4--lambda"/>');
    expect(store.symbol('missing')).toBeUndefined();
  });

  it('remembers a name missing from its file as not existing', async () => {
    const name = 'si:missing';
    const load = vi.fn(async (_shard: number): Promise<IconShard> => ({}));
    const store = iconStore(load);
    expect(store.resolve(name)).toBeUndefined();
    await store.loadPending();
    expect(store.pending()).toEqual([]);
    expect(load).toHaveBeenCalledTimes(1);
    expect(store.resolve(name)).toBeUndefined();
    expect(store.pending()).toEqual([]);
    await store.loadPending();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('loads one file for two pending names in the same shard', async () => {
    const [a, b] = pairInSameShard();
    const load = vi.fn(async (_shard: number): Promise<IconShard> => ({}));
    const store = iconStore(load);
    expect(store.resolve(a)).toBeUndefined();
    expect(store.resolve(b)).toBeUndefined();
    expect(store.pending()).toEqual([a, b]);
    await store.loadPending();
    expect(load).toHaveBeenCalledTimes(1);
    expect(load.mock.calls[0]?.[0]).toBe(shardOf(a));
    expect(store.pending()).toEqual([]);
  });

  it('loads each needed file once when loadPending calls overlap', async () => {
    const [a, b] = pairInSameShard();
    const gate = deferred<IconShard>();
    const load = vi.fn(async (_shard: number): Promise<IconShard> => gate.promise);
    const store = iconStore(load);
    store.resolve(a);
    store.resolve(b);
    const first = store.loadPending();
    const second = store.loadPending();
    expect(load).toHaveBeenCalledTimes(1);
    const entries: IconShard = {
      [a]: brandEntry(a.slice('si:'.length)),
      [b]: brandEntry(b.slice('si:'.length)),
    };
    gate.resolve(entries);
    await Promise.all([first, second]);
    expect(load).toHaveBeenCalledTimes(1);
    expect(store.resolve(a)).toEqual(entries[a]?.icon);
    expect(store.resolve(b)).toEqual(entries[b]?.icon);
    expect(store.pending()).toEqual([]);
  });

  it('leaves a name pending and not remembered when its request fails', async () => {
    const name = 'si:foo';
    let fail = true;
    const load = vi.fn(async (_shard: number): Promise<IconShard> => {
      if (fail) throw new TypeError('offline');
      return { [name]: brandEntry('foo') };
    });
    const store = iconStore(load);
    expect(store.resolve(name)).toBeUndefined();
    await expect(store.loadPending()).rejects.toThrow('offline');
    expect(store.pending()).toEqual([name]);
    expect(store.resolve(name)).toBeUndefined();
    expect(store.pending()).toEqual([name]);
    fail = false;
    await store.loadPending();
    expect(store.resolve(name)).toBeDefined();
    expect(store.pending()).toEqual([]);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('does not resolve inherited property names as icons or symbols', async () => {
    const store = iconStore(async () => ({}));
    for (const name of ['cloud:constructor', 'cloud:__proto__', 'si:constructor', 'aws4:constructor', 'tabler:toString']) {
      expect(store.resolve(name), name).toBeUndefined();
    }
    await store.loadPending();
    for (const name of ['cloud:constructor', 'cloud:__proto__', 'si:constructor', 'aws4:constructor', 'tabler:toString']) {
      expect(store.resolve(name), name).toBeUndefined();
    }
    for (const id of ['si-constructor', 'si-__proto__', 'vi-constructor', 'vi-__proto__', 'sl-constructor', 'sl-__proto__', 'ix-aws4--constructor', 'ix-tabler--toString']) {
      expect(store.symbol(id), id).toBeUndefined();
    }
  });

  it('rejects invalid names without queueing a request', async () => {
    const long = `si:${'a'.repeat(98)}`;
    expect(long).toHaveLength(101);
    const load = vi.fn(async (_shard: number): Promise<IconShard> => ({}));
    const store = iconStore(load);
    for (const name of ['serv', 'si:a,b', long, 'aws4:Bad Key', 'cloud:', 'nope:x']) {
      expect(store.resolve(name), name).toBeUndefined();
    }
    expect(store.pending()).toEqual([]);
    await store.loadPending();
    expect(load).not.toHaveBeenCalled();
  });

  it('accepts a name of exactly 100 characters', () => {
    const name = `si:${'a'.repeat(97)}`;
    expect(name).toHaveLength(100);
    const store = iconStore(async () => ({}));
    expect(store.resolve(name)).toBeUndefined();
    expect(store.pending()).toEqual([name]);
  });

  it('clears pending names for a new job while keeping loaded files', async () => {
    const name = 'si:foo';
    const load = vi.fn(async (_shard: number): Promise<IconShard> => ({ [name]: brandEntry('foo') }));
    const store = iconStore(load);
    expect(store.resolve(name)).toBeUndefined();
    await store.loadPending();
    let other = 'si:other';
    for (let i = 0; shardOf(other) === shardOf(name); i++) other = `si:other-${i}`;
    expect(store.resolve(other)).toBeUndefined();
    expect(store.pending()).toEqual([other]);
    store.begin();
    expect(store.pending()).toEqual([]);
    expect(store.resolve(name)).toEqual(brandEntry('foo').icon);
    expect(store.pending()).toEqual([]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('keeps a pending name from a new job when an older shard request finishes late', async () => {
    const failing = 'si:first';
    const late = nameInOtherShard(failing);
    const gate = deferred<IconShard>();
    const load = vi.fn(async (shard: number): Promise<IconShard> => {
      if (shard === shardOf(failing)) throw new Error('server error');
      return gate.promise;
    });
    const store = iconStore(load);
    store.begin();
    expect(store.resolve(failing)).toBeUndefined();
    expect(store.resolve(late)).toBeUndefined();
    await expect(store.loadPending()).rejects.toThrow('server error');
    expect(load).toHaveBeenCalledTimes(2);

    store.begin();
    expect(store.resolve(late)).toBeUndefined();
    expect(store.pending()).toEqual([late]);
    const entry = brandEntry('late');
    gate.resolve({ [late]: entry });
    await store.loadPending();
    expect(store.pending()).toEqual([late]);
    expect(store.resolve(late)).toEqual(entry.icon);
    expect(store.pending()).toEqual([]);
  });

  it('accepts every real brand, vendor and library icon name', async () => {
    const brands = Object.values(simpleIcons)
      .filter((icon): icon is SimpleIcon => typeof icon === 'object' && icon !== null && 'slug' in icon && 'path' in icon)
      .map((icon) => `si:${icon.slug}`);

    const vendorData = readJson(join(ENGINE_ASSETS, 'vendor-icons.json'));
    const vendors = typeof vendorData === 'object' && vendorData !== null
      ? Object.keys(vendorData).map((key) => `cloud:${key}`)
      : [];

    const libs: string[] = [];
    for (const entry of readdirSync(join(ENGINE_ICONS), { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const indexPath = join(ENGINE_ICONS, entry.name, 'index.json');
      if (!existsSync(indexPath)) continue;
      const index = readJson(indexPath);
      if (typeof index !== 'object' || index === null || !('lib' in index) || !('rows' in index)) continue;
      const { lib, rows } = index;
      if (typeof lib !== 'string' || !Array.isArray(rows)) continue;
      for (const row of rows) {
        if (Array.isArray(row) && typeof row[0] === 'string') libs.push(`${lib}:${row[0]}`);
      }
    }

    const names = new Set([...brands, ...vendors, ...libs]);
    expect(names.size).toBeGreaterThan(6000);
    const load = vi.fn(async (_shard: number): Promise<IconShard> => ({}));
    const store = iconStore(load);
    for (const name of names) expect(store.resolve(name), name).toBeUndefined();
    const pending = new Set(store.pending());
    expect(pending.size).toBe(names.size);
    expect([...names].filter((name) => !pending.has(name))).toEqual([]);
    await store.loadPending();
    expect(load).toHaveBeenCalledTimes(new Set([...names].map(shardOf)).size);
    expect(store.pending()).toEqual([]);
  });
});
