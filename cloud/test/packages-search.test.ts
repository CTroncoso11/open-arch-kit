import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PACKAGE_ORDERS, type PackageKind, type PackageSummary } from '../../src/cloud-api.js';
import type { CloudApp } from '../src/app.js';
import { packageFavourites, packages } from '../src/db/schema.js';
import { encodeCursor, searchTextOf } from '../src/packages/search.js';
import { Client, googleUser } from './helpers.js';
import { API, at, author, idOf, names, page, publish, startCloud } from './packages-helpers.js';

let app: CloudApp;
beforeEach(async () => {
  app = await startCloud();
});
afterEach(() => app.close());

const anybody = (): Client => new Client(app.url);

type NewPackage = typeof packages.$inferInsert;
const rowOf = (name: string, more: Partial<NewPackage> = {}): NewPackage => {
  const says = { owner: 'acme', name, title: name, description: '', author: 'Ana', ...more };
  return { license: 'MIT', level: 'public', kinds: ['styles'], latestVersion: 1, search: searchTextOf(says), ...says };
};

async function all(c: Client, query: string): Promise<PackageSummary[]> {
  const out: PackageSummary[] = [];
  for (let cursor: string | null = ''; cursor !== null; ) {
    const got = await page(c, `${query}${cursor ? `&cursor=${cursor}` : ''}`);
    out.push(...got.items);
    cursor = got.cursor;
  }
  return out;
}

describe('the search', () => {
  it('looks in the title, the name, the author and the description, without case nor accents', async () => {
    await app.db.insert(packages).values([
      rowOf('one', { title: 'Versión Única' }),
      rowOf('two', { description: 'Notas de café 100%' }),
      rowOf('three', { author: 'José' }),
      rowOf('four', { kinds: ['effects', 'icons'] }),
      rowOf('hidden-one', { hidden: true }),
      rowOf('link-one', { level: 'link' }),
      rowOf('gone-one', { removedAt: new Date() }),
    ]);
    const search = async (query: string): Promise<string[]> => names(await page(anybody(), query));
    expect(await search('q=version%20unica')).toEqual(['acme/one']);
    expect(await search('q=CAF%C3%89')).toEqual(['acme/two']);
    expect(await search('q=jose')).toEqual(['acme/three']);
    expect(await search('q=acme/four')).toEqual(['acme/four']);
    expect(await search('q=100%25')).toEqual(['acme/two']);
    expect(await search('q=%25')).toEqual(['acme/two']);
    expect(await search('q=-one')).toEqual([]);
    expect(await search(`q=${encodeURIComponent("' or 1=1 --")}`)).toEqual([]);
    expect(await search('kind=icons')).toEqual(['acme/four']);
    expect(await search('q=one&kind=effects')).toEqual([]);
    for (const bad of ['q=%00', 'kind=other', 'order=other', 'list=other', `q=${'x'.repeat(101)}`]) expect(await anybody().status('GET', `${API}/packages?${bad}`), bad).toBe(400);
  });

  it('lists for the community only what everybody sees, also to who made the rest', async () => {
    const ana = await author(app, 'ana', 'acme');
    const ownerUserId = await idOf(ana);
    await app.db.insert(packages).values([
      rowOf('open', { ownerUserId }),
      rowOf('hidden', { ownerUserId, hidden: true }),
      rowOf('link', { ownerUserId, level: 'link' }),
      rowOf('private', { ownerUserId, level: 'private' }),
      rowOf('gone', { ownerUserId, removedAt: new Date() }),
    ]);
    for (const c of [ana, anybody()]) for (const order of PACKAGE_ORDERS) expect(names(await page(c, `order=${order}`)), order).toEqual(['acme/open']);
    expect(names(await page(ana, 'list=mine')).sort()).toEqual(['acme/hidden', 'acme/link', 'acme/open', 'acme/private']);
  });

  it.each(PACKAGE_ORDERS)('goes by %s in pages that neither repeat nor skip, also with equal counts', async (order) => {
    const now = Date.now();
    const rows = Array.from({ length: 60 }, (_, i) => rowOf(`p-${String((i * 37) % 60).padStart(2, '0')}`, { owner: i % 2 ? 'acme' : 'beto', likes: i % 3, uses: i % 2, updatedAt: new Date(now - (i % 4)) }));
    await app.db.insert(packages).values(rows);
    const seen = await all(anybody(), `order=${order}`);
    expect(new Set(seen.map(({ owner, name }) => `${owner}/${name}`)).size).toBe(60);
    expect(seen).toHaveLength(60);
    const rank = (item: PackageSummary): number => (order === 'newest' ? Date.parse(item.updatedAt) : item[order]);
    expect(seen.map(rank)).toEqual(seen.map(rank).sort((a, b) => b - a));
  });

  it('does not skip a package whose date the database keeps with microseconds', async () => {
    await app.db.insert(packages).values(Array.from({ length: 30 }, (_, i) => rowOf(`p-${i}`)));
    expect(await all(anybody(), 'order=newest')).toHaveLength(30);
  });

  it('refuses a cursor that it did not give', async () => {
    const ask = (cursor: string, order = 'likes'): Promise<number> => anybody().status('GET', `${API}/packages?order=${order}&cursor=${cursor}`);
    const good = { order: 'likes', rank: 3, owner: 'acme', name: 'brand' } as const;
    expect(await ask(encodeCursor(good))).toBe(200);
    expect(await ask(encodeCursor({ ...good, rank: 1e300 }))).toBe(200);
    expect(await ask(encodeCursor(good), 'uses')).toBe(400);
    expect(await ask(encodeCursor({ ...good, name: 'a\0b' }))).toBe(400);
    for (const bad of ['', 'nope', 'bnVsbA', 'W10']) expect(await ask(bad), bad).toBe(400);
  });
});

it('tells only the name of a favourite that is not available, also through the search and the order', async () => {
  const ana = await author(app, 'ana', 'acme');
  const beto = await googleUser(app.url, 'beto');
  await publish(ana, 'acme/brand', { title: 'Before', lines: ['icon dot "<svg viewBox=\'0 0 4 4\'><path d=\'M0 0h4v4H0z\'/></svg>"'] });
  await beto.json('PUT', at('acme/brand', '/favourite'));
  await ana.json('POST', at('acme/brand', '/like'));
  await publish(ana, 'acme/brand', { version: 2, level: 'private', title: 'Secret plan' });
  expect((await page(beto, 'list=favourites')).items).toEqual([
    { owner: 'acme', name: 'brand', title: '', description: '', author: '', license: '', level: 'private', kinds: [], version: 0, likes: 0, uses: 0, liked: false, favourite: true, mine: false, official: false, available: false, updatedAt: new Date(0).toISOString() },
  ]);
  expect(names(await page(beto, 'list=favourites&q=brand'))).toEqual(['acme/brand']);
  expect(names(await page(beto, 'list=favourites&q=secret'))).toEqual([]);
  expect(names(await page(beto, 'list=favourites&kind=styles'))).toEqual([]);

  const kinds: PackageKind[] = ['styles'];
  await app.db.insert(packages).values(Array.from({ length: 30 }, (_, i) => rowOf(`p-${i}`, { level: 'private', kinds, likes: 7 + i })));
  const userId = await idOf(beto);
  await app.db.insert(packageFavourites).values(Array.from({ length: 30 }, (_, i) => ({ userId, owner: 'acme', name: `p-${i}` })));
  const { cursor } = await page(beto, 'list=favourites&order=likes');
  expect(JSON.parse(Buffer.from(cursor ?? '', 'base64url').toString())).toMatchObject({ rank: 0 });
  expect(await all(beto, 'list=favourites&order=likes')).toHaveLength(31);
});
