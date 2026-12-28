import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { writeIconLibFixture } from './test-utils/icon-lib-fixture.js';
import { useIconLibsDir } from 'oak-format/engine/icon-libs.js';
import { iconSymbols, isIconName, LOCAL_ICONS, resolveIcon, VENDOR_PREFIX } from 'oak-format/engine/icons.js';
import { searchBrands, searchIconLibs, vendorIconNames } from './icon-search.js';
import { icon } from 'oak-format/engine/svg.js';
import { TECH } from 'oak-format/engine/tech.js';

describe('isIconName', () => {
  it.each(LOCAL_ICONS)('accepts the local icon %s', (name) => {
    expect(isIconName(name)).toBe(true);
  });

  it.each(['si:postgresql', 'si:nestjs', 'cloud:gcp-cloudrun', 'cloud:aws-lambda'])('accepts %s', (name) => {
    expect(isIconName(name)).toBe(true);
  });

  it.each([
    '',
    'nope',
    'postgresql',
    'si:',
    'si:no-such-brand-xyz',
    'cloud:',
    'cloud:gcp-nope',
    'DB',
    'si:PostgreSQL',
    'cloud:db',
    'cloud:constructor',
    'cloud:__proto__',
    'si:constructor',
    'aws4:constructor',
    'tabler:toString',
  ])('rejects %j', (name) => {
    expect(isIconName(name)).toBe(false);
  });
});

describe('resolveIcon', () => {
  it('resolves a local icon to its i- symbol', () => {
    expect(resolveIcon('db')).toEqual({ kind: 'local', id: 'i-db' });
  });

  it('resolves a Simple Icons brand with color, path and title', () => {
    const res = resolveIcon('si:postgresql');
    expect(res).toMatchObject({ kind: 'brand', id: 'si-postgresql', title: 'PostgreSQL' });
    if (res?.kind !== 'brand') throw new Error('se esperaba una marca');
    expect(res.hex).toMatch(/^#[0-9A-F]{6}$/i);
    expect(res.path.length).toBeGreaterThan(10);
  });

  it('resolves a vendor icon to its vi- symbol', () => {
    expect(resolveIcon('cloud:gcp-bigquery')).toEqual({ kind: 'vendor', id: 'vi-gcp-bigquery' });
  });

  it.each(['cloud:constructor', 'cloud:__proto__', 'si:constructor', 'aws4:constructor', 'tabler:toString'])(
    'does not resolve the inherited property name %s',
    (name) => {
      expect(resolveIcon(name)).toBeUndefined();
    },
  );
});

describe('iconSymbols', () => {
  it('is empty for a body without brand or vendor references', () => {
    expect(iconSymbols('')).toBe('');
    expect(iconSymbols('<use href="#i-db"/><use href="#i-server"/>')).toBe('');
  });

  it('emits one symbol per used brand or vendor icon, even when referenced twice', () => {
    const body = '<use href="#si-postgresql"/><use href="#si-postgresql"/><use href="#vi-gcp-pubsub"/>';
    const out = iconSymbols(body);
    expect(out.match(/<symbol /g)).toHaveLength(2);
    expect(out).toMatch(/^<symbol id="si-postgresql" viewBox="0 0 24 24"><path d="[^"]+" fill="currentColor"\/><\/symbol>/);
    expect(out).toMatch(/<symbol id="vi-gcp-pubsub" viewBox="[^"]+"><g fill="#000" stroke="none">/);
  });

  it('skips references to unknown brands or vendor icons', () => {
    expect(iconSymbols('<use href="#si-no-such-brand-xyz"/><use href="#vi-nope"/>')).toBe('');
  });

  it('skips references that name inherited properties', () => {
    const body =
      '<use href="#si-constructor"/><use href="#si-__proto__"/><use href="#vi-constructor"/><use href="#vi-__proto__"/>' +
      '<use href="#sl-constructor"/><use href="#sl-__proto__"/><use href="#ix-aws4--constructor"/><use href="#ix-tabler--toString"/>';
    expect(iconSymbols(body)).toBe('');
  });

  it('puts brands before vendor icons regardless of body order', () => {
    const out = iconSymbols('<use href="#vi-aws-lambda"/><use href="#si-redis"/>');
    expect(out.indexOf('si-redis')).toBeLessThan(out.indexOf('vi-aws-lambda'));
  });
});

describe('vendorIconNames', () => {
  it('lists prefixed vendor icons that all resolve', () => {
    const names = vendorIconNames();
    expect(names.length).toBeGreaterThan(20);
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) {
      expect(n.startsWith(VENDOR_PREFIX)).toBe(true);
      expect(resolveIcon(n)?.kind).toBe('vendor');
    }
  });
});

describe('searchBrands', () => {
  it('ranks vendor icons before Simple Icons brands', () => {
    expect(searchBrands('sql').map((h) => h.slug)).toEqual(['cloud:gcp-cloudsql', 'cloud:azure-sql', 'cloud:azure-sqlserver', 'si:mysql', 'si:postgresql', 'si:sqlalchemy', 'si:sqlite']);
  });

  it('returns the vendor icon first for a product name', () => {
    expect(searchBrands('cloudrun')[0]).toEqual({ slug: 'cloud:gcp-cloudrun', title: 'gcp-cloudrun' });
  });

  it('matches brands by slug or title, case-insensitively', () => {
    expect(searchBrands('POSTGRES').map((h) => h.slug)).toContain('si:postgresql');
    expect(searchBrands('google cloud s').map((h) => h.slug)).toEqual(['si:googlecloudspanner', 'si:googlecloudstorage']);
  });

  it('matches vendor icons by their name, not by the "cloud:" prefix', () => {
    expect(searchBrands('ou', 500).filter((h) => !h.title.toLowerCase().includes('ou'))).toEqual([]);
  });

  it('respects the limit and returns nothing for an unknown query', () => {
    expect(searchBrands('a', 5)).toHaveLength(5);
    expect(searchBrands('a')).toHaveLength(40);
    expect(searchBrands('zzzzqqqqxxxx')).toEqual([]);
  });

  it('returns slugs that are valid icon names', () => {
    for (const h of searchBrands('data', 60)) expect(isIconName(h.slug)).toBe(true);
  });
});

describe('icons used by the tech catalog', () => {
  it('every tech icon resolves to the kind its prefix announces', () => {
    for (const t of TECH.values()) {
      const kind = t.icon.startsWith('si:') ? 'brand' : t.icon.startsWith(VENDOR_PREFIX) ? 'vendor' : 'local';
      expect(resolveIcon(t.icon)?.kind, `${t.key}: ${t.icon}`).toBe(kind);
    }
  });
});

describe('library icons', () => {
  it('does not treat inherited property names as library icons', () => {
    const dir = mkdtempSync(join(tmpdir(), 'oak-icons-'));
    mkdirSync(join(dir, 'aws4'), { recursive: true });
    const licence = { holder: 'x', terms: 'x', url: 'x', source: 'x', sourceLicence: 'x', trademark: 'x' };
    writeFileSync(
      join(dir, 'aws4', 'meta.json'),
      JSON.stringify({ id: 'aws4', label: 'AWS', status: 'ready', count: 0, shards: 1, categories: [], version: 'v1', skipped: 0, licence }),
    );
    writeFileSync(
      join(dir, 'aws4', 'index.json'),
      JSON.stringify({ lib: 'aws4', version: 'v1', rows: [['constructor', 'Constructor', 0, 0, '']] }),
    );
    writeFileSync(join(dir, 'aws4', 'bodies-0.json'), JSON.stringify({ lib: 'aws4', shard: 0, icons: {} }));
    useIconLibsDir(dir);
    try {
      expect(isIconName('aws4:constructor')).toBe(false);
      expect(resolveIcon('aws4:constructor')).toBeUndefined();
      expect(iconSymbols('<use href="#ix-aws4--constructor"/>')).toBe('');
    } finally {
      useIconLibsDir();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('resolves library names, emits their symbols and searches them', () => {
    const dir = mkdtempSync(join(tmpdir(), 'oak-icons-'));
    writeIconLibFixture(dir);
    useIconLibsDir(dir);
    try {
      expect(isIconName('aws4:lambda')).toBe(true);
      expect(isIconName('aws4:nope')).toBe(false);
      expect(resolveIcon('aws4:lambda')).toEqual({ kind: 'lib', id: 'ix-aws4--lambda', ref: { lib: 'aws4', key: 'lambda' } });
      expect(iconSymbols('<use href="#ix-aws4--lambda"/><use href="#ix-aws4--lambda"/><use href="#ix-aws4--nope"/>')).toBe(
        '<symbol id="ix-aws4--lambda" viewBox="0 0 24 24"><path id="ix-aws4--lambda-p" d="M0 0h24v24H0z" fill="#ff9900"/></symbol>',
      );
      expect(searchIconLibs('lambda').map((hit) => hit.name)).toContain('aws4:lambda');
      expect(searchIconLibs('database', 10, 'aws4').map((hit) => hit.name)).toContain('aws4:rds');
      expect(searchIconLibs('lambda', 10, 'gcp')).toEqual([]);
      expect(icon('aws4:lambda', 1, 2, 24, 'ic', true)).toBe(
        '<use href="#ix-aws4--lambda" x="1" y="2" width="24" height="24" class="ic"/>',
      );
    } finally {
      useIconLibsDir();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
