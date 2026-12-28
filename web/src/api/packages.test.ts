import { afterEach, describe, expect, it, vi } from 'vitest';
import { packages } from './packages';

const respond = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const empty = (): Response => new Response(null, { status: 204 });

function stub(response: Response): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async (): Promise<Response> => response);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const SUMMARY = {
  owner: 'oak',
  name: 'brand',
  title: 'Brand',
  description: 'A look',
  author: 'Oak',
  license: 'CC0-1.0',
  level: 'public',
  kinds: ['styles'],
  version: 2,
  likes: 3,
  uses: 5,
  liked: false,
  favourite: false,
  mine: false,
  official: true,
  available: true,
  updatedAt: '2026-12-28T10:00:00Z',
};

const VERSION = {
  package: SUMMARY,
  version: 2,
  latest: 2,
  text: 'package oak/brand 2\n',
  notes: 'Better',
  createdAt: '2026-12-28T10:00:00Z',
  basedOn: null,
  hidden: null,
};

afterEach(() => vi.unstubAllGlobals());

describe('packages client', () => {
  it('searches with every filter of the query', async () => {
    const fetchMock = stub(respond({ items: [SUMMARY], cursor: 'next' }));
    const page = await packages.search({ list: 'community', q: 'brand', kind: 'styles', order: 'likes', cursor: 'abc' });
    expect(page.items[0]?.title).toBe('Brand');
    expect(page.cursor).toBe('next');
    expect(fetchMock).toHaveBeenCalledWith('/api/cloud/packages?list=community&q=brand&kind=styles&order=likes&cursor=abc', { method: 'GET', credentials: 'same-origin' });
  });

  it('reads the latest version, one exact version and the list of versions', async () => {
    stub(respond(VERSION));
    expect((await packages.latest('oak', 'brand')).version).toBe(2);
    stub(respond(VERSION));
    expect((await packages.version('oak', 'brand', 2)).package.owner).toBe('oak');
    stub(respond([{ version: 2, notes: 'Better', createdAt: '2026-12-28T10:00:00Z' }]));
    expect(await packages.versions('oak', 'brand')).toEqual([{ version: 2, notes: 'Better', createdAt: '2026-12-28T10:00:00Z' }]);
  });

  it('publishes and gives back the summary of the package', async () => {
    const body = { text: 'package oak/brand 2\n', description: 'A look', notes: '', level: 'public' as const, rights: true as const };
    const fetchMock = stub(respond(VERSION));
    expect((await packages.publish(body)).title).toBe('Brand');
    expect(fetchMock).toHaveBeenCalledWith('/api/cloud/packages', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  });

  it('likes, unlikes, keeps favourites and counts a use', async () => {
    const like = stub(respond({ likes: 4, liked: true }));
    expect(await packages.like('oak', 'brand')).toEqual({ likes: 4, liked: true });
    expect(like).toHaveBeenCalledWith('/api/cloud/packages/oak/brand/like', { method: 'POST', credentials: 'same-origin' });
    stub(respond({ likes: 3, liked: false }));
    expect(await packages.unlike('oak', 'brand')).toEqual({ likes: 3, liked: false });
    stub(empty());
    await packages.favourite('oak', 'brand');
    await packages.unfavourite('oak', 'brand');
    await packages.use('oak', 'brand');
  });

  it('reports, answers, chooses the owner and reviews', async () => {
    stub(empty());
    await packages.report('oak', 'brand', { reason: 'spam', text: '  advertisement ' });
    stub(respond(VERSION));
    expect((await packages.answer('oak', 'brand', 'Thanks')).package.name).toBe('brand');
    await packages.decide('oak', 'brand', 'hide', 'reason');

    stub(respond({ owner: null }));
    expect(await packages.owner()).toEqual({ owner: null });
    const claim = stub(respond({ owner: 'ana' }));
    expect(await packages.claimOwner('ana')).toBe('ana');
    expect(claim).toHaveBeenCalledWith('/api/cloud/packages-owner', { method: 'PUT', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ owner: 'ana' }) });

    stub(respond([{ package: SUMMARY, hidden: false, answer: null, reports: [{ reason: 'spam', text: 'Charge', createdAt: '2026-12-28T10:00:00Z' }] }]));
    expect(await packages.review()).toHaveLength(1);
  });

  it('reads the content of a diagram from its JSON export', async () => {
    const fetchMock = stub(respond({ type: 'flow', nodes: [], edges: [] }));
    expect(await packages.diagram('d1')).toEqual({ type: 'flow', nodes: [], edges: [] });
    expect(fetchMock).toHaveBeenCalledWith('/api/cloud/docs/d1/export?format=json', { method: 'GET', credentials: 'same-origin' });
  });

  it('turns a server error into a CloudError and refuses a bad answer', async () => {
    stub(respond({ message: 'No existe' }, 404));
    await expect(packages.latest('oak', 'brand')).rejects.toMatchObject({ status: 404, message: 'No existe' });
    stub(respond({ items: 'no' }));
    await expect(packages.search({})).rejects.toThrow();
  });
});
