// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type IconBodiesFile,
  type IconIndexFile,
  type IconIndexRow,
  type IconLibId,
  type IconLibMeta,
  type IconManifest,
} from '../../../src/model/index.ts';
import type { WebIconSource } from '../icons/source';
import { useIcons } from './icons';

const SHARD_SIZE = 120;

const licence = (holder: string) => ({
  holder,
  terms: 'para diagramas',
  url: 'https://example.test/icons',
  source: 'test',
  sourceLicence: 'test',
  trademark: 'marca',
});

function rowsOf(lib: IconLibId, count: number): IconIndexRow[] {
  return Array.from({ length: count }, (_, i) => {
    const key = `icon-${i}`;
    const title = lib === 'aws4' && i === 5 ? 'Lambda' : `Icon ${i}`;
    return [key, title, i % 2, Math.floor(i / SHARD_SIZE), 'alpha beta'] as const;
  });
}

function metaOf(id: IconLibId, count: number, status: IconLibMeta['status']): IconLibMeta {
  return {
    id,
    label: id === 'aws4' ? 'AWS' : id === 'gcp' ? 'Google Cloud' : 'Atlassian',
    status,
    ...(status === 'blocked'
      ? { reason: 'Atlassian no permite redistribuir sus íconos.', substitutes: ['si:jira'] }
      : {}),
    count,
    shards: Math.ceil(count / SHARD_SIZE),
    categories: ['Compute', 'Storage'],
    version: `${id}-v1`,
    skipped: 0,
    licence: licence(id === 'aws4' ? 'Amazon Web Services, Inc.' : id === 'gcp' ? 'Google LLC' : 'Atlassian Pty Ltd'),
  };
}

interface Fake {
  source: WebIconSource;
  manifest: ReturnType<typeof vi.fn>;
  index: ReturnType<typeof vi.fn>;
  shard: ReturnType<typeof vi.fn>;
  meta: Record<'aws4' | 'gcp' | 'atlassian', IconLibMeta>;
  rows: Record<'aws4' | 'gcp', IconIndexRow[]>;
}

function makeFake(gate?: { promise: Promise<void>; release: () => void }): Fake {
  const meta = {
    aws4: metaOf('aws4', 1012, 'ready'),
    gcp: metaOf('gcp', 988, 'ready'),
    atlassian: metaOf('atlassian', 0, 'blocked'),
  };
  const rows = { aws4: rowsOf('aws4', 1012), gcp: rowsOf('gcp', 988) };
  const manifest: IconManifest = { libs: [meta.aws4, meta.gcp, meta.atlassian] };

  const manifestFn = vi.fn(async (): Promise<IconManifest> => manifest);
  const indexFn = vi.fn(async (m: IconLibMeta): Promise<IconIndexFile> => {
    if (m.id !== 'aws4' && m.id !== 'gcp') throw new Error(`blocked: ${m.id}`);
    return { lib: m.id, version: m.version, rows: rows[m.id] };
  });
  const shardFn = vi.fn(async (m: IconLibMeta, n: number): Promise<IconBodiesFile> => {
    if (m.id !== 'aws4' && m.id !== 'gcp') throw new Error(`blocked: ${m.id}`);
    if (gate && m.id === 'aws4' && n === 0) await gate.promise;
    const icons: Record<string, { vb: string; body: string }> = {};
    for (const row of rows[m.id]) {
      if (row[3] === n) icons[row[0]] = { vb: '0 0 24 24', body: `<path d="M${n} 0h1v1z"/>` };
    }
    return { lib: m.id, shard: n, icons };
  });

  return {
    source: { manifest: manifestFn, index: indexFn, shard: shardFn },
    manifest: manifestFn,
    index: indexFn,
    shard: shardFn,
    meta,
    rows,
  };
}

beforeEach(() => {
  const fake = makeFake();
  useIcons.getState().setIconSource(fake.source);
});

describe('useIcons store', () => {
  it('loads the manifest once and never fetches blocked libraries', async () => {
    const fake = makeFake();
    useIcons.getState().setIconSource(fake.source);
    expect(useIcons.getState().manifest).toBeUndefined();
    expect(fake.manifest).not.toHaveBeenCalled();

    await useIcons.getState().loadManifest();
    await useIcons.getState().loadManifest();
    expect(fake.manifest).toHaveBeenCalledTimes(1);
    expect(useIcons.getState().manifest?.libs.map((l) => l.id)).toEqual(['aws4', 'gcp', 'atlassian']);

    await useIcons.getState().loadIndex('atlassian');
    expect(fake.index).not.toHaveBeenCalled();
    expect(useIcons.getState().status.atlassian).toBe('idle');
  });

  it('loads one index lazily and de-duplicates concurrent calls', async () => {
    const fake = makeFake();
    useIcons.getState().setIconSource(fake.source);
    await Promise.all([useIcons.getState().loadIndex('aws4'), useIcons.getState().loadIndex('aws4')]);
    expect(fake.index).toHaveBeenCalledTimes(1);
    expect(fake.index.mock.calls[0]?.[0]).toMatchObject({ id: 'aws4', version: 'aws4-v1' });
    expect(useIcons.getState().status.aws4).toBe('ready');
    expect(useIcons.getState().prepared.aws4?.rows).toHaveLength(1012);
    expect(useIcons.getState().prepared.gcp).toBeUndefined();
    expect(useIcons.getState().status.gcp).toBe('idle');
  });

  it('loadAllIndexes loads every ready library in parallel once', async () => {
    const fake = makeFake();
    useIcons.getState().setIconSource(fake.source);
    await useIcons.getState().loadAllIndexes();
    expect(fake.index).toHaveBeenCalledTimes(2);
    expect(fake.index.mock.calls.map((call) => (call[0] as IconLibMeta).id).sort()).toEqual(['aws4', 'gcp']);
    expect(useIcons.getState().status).toMatchObject({ aws4: 'ready', gcp: 'ready', atlassian: 'idle' });

    await useIcons.getState().loadAllIndexes();
    expect(fake.index).toHaveBeenCalledTimes(2);
    expect(fake.manifest).toHaveBeenCalledTimes(1);
  });

  it('loadBodies groups names by shard, one request per shard, and de-duplicates repeats', async () => {
    const fake = makeFake();
    useIcons.getState().setIconSource(fake.source);
    await useIcons.getState().loadAllIndexes();
    fake.shard.mockClear();

    await useIcons.getState().loadBodies(['aws4:icon-0', 'aws4:icon-121', 'aws4:icon-1', 'gcp:icon-0', 'aws4:missing', 'nope']);
    expect(fake.shard).toHaveBeenCalledTimes(3);
    const calls = fake.shard.mock.calls.map((call) => `${(call[0] as IconLibMeta).id}:${call[1] as number}`);
    expect(calls.sort()).toEqual(['aws4:0', 'aws4:1', 'gcp:0']);
    const bodies = useIcons.getState().bodies;
    expect(bodies['aws4:icon-0']).toBeDefined();
    expect(bodies['aws4:icon-121']).toBeDefined();
    expect(bodies['aws4:icon-1']).toBeDefined();
    expect(bodies['gcp:icon-0']).toBeDefined();

    await useIcons.getState().loadBodies(['aws4:icon-0', 'aws4:icon-2']);
    expect(fake.shard).toHaveBeenCalledTimes(3);
  });

  it('loadBodies awaits an in-flight shard instead of requesting it twice', async () => {
    let release!: () => void;
    const gate = { promise: new Promise<void>((resolve) => (release = resolve)), release: () => release() };
    const fake = makeFake(gate);
    useIcons.getState().setIconSource(fake.source);
    await useIcons.getState().loadIndex('aws4');
    fake.shard.mockClear();

    const first = useIcons.getState().loadBodies(['aws4:icon-0']);
    await Promise.resolve();
    expect(fake.shard).toHaveBeenCalledTimes(1);
    const second = useIcons.getState().loadBodies(['aws4:icon-1']);
    gate.release();
    await Promise.all([first, second]);
    expect(fake.shard).toHaveBeenCalledTimes(1);
    expect(useIcons.getState().bodies['aws4:icon-1']).toBeDefined();
  });

  it('builds an IconCatalog over loaded indexes', async () => {
    const fake = makeFake();
    useIcons.getState().setIconSource(fake.source);
    expect(useIcons.getState().catalog().has('aws4:icon-0')).toBe(false);
    await useIcons.getState().loadAllIndexes();
    const catalog = useIcons.getState().catalog();
    expect(catalog.has('aws4:icon-5')).toBe(true);
    expect(catalog.has('aws4:nope')).toBe(false);
    expect(catalog.has('atlassian:x')).toBe(false);
    expect(catalog.libs().map((l) => l.id)).toContain('aws4');
    const hits = catalog.search('lambda', 10);
    expect(hits[0]).toMatchObject({ name: 'aws4:icon-5', title: 'Lambda', category: 'Storage' });
  });

  it('marks a library as error when its index fails and recovers on retry', async () => {
    const fake = makeFake();
    let fail = true;
    const source: WebIconSource = {
      manifest: fake.source.manifest,
      index: async (meta) => {
        if (fail) throw new Error('offline');
        return fake.source.index(meta);
      },
      shard: fake.source.shard,
    };
    useIcons.getState().setIconSource(source);
    await useIcons.getState().loadIndex('aws4');
    expect(useIcons.getState().status.aws4).toBe('error');
    fail = false;
    await useIcons.getState().loadIndex('aws4');
    expect(useIcons.getState().status.aws4).toBe('ready');
  });

  it('setIconSource resets loaded state and ignores stale responses', async () => {
    let release!: () => void;
    const gate = { promise: new Promise<void>((resolve) => (release = resolve)), release: () => release() };
    const fake = makeFake(gate);
    useIcons.getState().setIconSource(fake.source);
    await useIcons.getState().loadIndex('aws4');
    const stale = useIcons.getState().loadBodies(['aws4:icon-0']);
    const next = makeFake();
    useIcons.getState().setIconSource(next.source);
    gate.release();
    await stale;
    expect(useIcons.getState().prepared).toEqual({});
    expect(useIcons.getState().bodies).toEqual({});
  });
});
