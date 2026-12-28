import { describe, expect, it, vi } from 'vitest';
import { loadContent, tokenOf } from './load';

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('loadContent', () => {
  it('reads the content of the link without credentials', async () => {
    const fetcher = vi.fn(async () => json({ title: 'Shop', text: 'a -> b' }));
    await expect(loadContent('abc', fetcher)).resolves.toEqual({ kind: 'ready', content: { title: 'Shop', text: 'a -> b' } });
    expect(fetcher).toHaveBeenCalledWith('/api/cloud/links/abc/content', expect.objectContaining({ credentials: 'omit' }));
  });

  it.each([
    [404, 'gone'],
    [410, 'gone'],
    [429, 'busy'],
    [409, 'noText'],
    [500, 'failed'],
  ] as const)('answers %i as %s', async (status, kind) => {
    const fetcher = vi.fn(async () => new Response(null, { status }));
    await expect(loadContent('abc', fetcher)).resolves.toEqual({ kind });
  });

  it('answers failed when the content is not a link content', async () => {
    const fetcher = vi.fn(async () => json({ title: 'Shop' }));
    await expect(loadContent('abc', fetcher)).resolves.toEqual({ kind: 'failed' });
  });

  it('answers failed when the body is not JSON', async () => {
    const fetcher = vi.fn(async () => new Response('not json', { status: 200 }));
    await expect(loadContent('abc', fetcher)).resolves.toEqual({ kind: 'failed' });
  });

  it('answers failed when the network fails', async () => {
    const fetcher = vi.fn(async (): Promise<Response> => {
      throw new Error('offline');
    });
    await expect(loadContent('abc', fetcher)).resolves.toEqual({ kind: 'failed' });
  });

  it('asks the server each time, but lets it answer that nothing changed', async () => {
    const fetcher = vi.fn(async () => json({ title: '', text: '' }));
    await loadContent('abc', fetcher);
    expect(fetcher).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ cache: 'no-cache' }));
  });

  it('answers failed when the server never answers', async () => {
    const giveUp = new AbortController();
    const patience = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(giveUp.signal);
    const fetcher = vi.fn(
      (_url: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('timeout')))),
    );
    const loaded = loadContent('abc', fetcher);
    giveUp.abort();
    await expect(loaded).resolves.toEqual({ kind: 'failed' });
    patience.mockRestore();
  });

  it('encodes the token in the address', async () => {
    const fetcher = vi.fn(async () => json({ title: '', text: '' }));
    await loadContent('a/b c', fetcher);
    expect(fetcher).toHaveBeenCalledWith('/api/cloud/links/a%2Fb%20c/content', expect.any(Object));
  });
});

describe('tokenOf', () => {
  it('reads the token of /e/<token>', () => {
    expect(tokenOf('/e/abc_123')).toBe('abc_123');
    expect(tokenOf('/e/abc_123/')).toBe('abc_123');
    expect(tokenOf('/e/a%2Fb')).toBe('a/b');
  });

  it('is empty for any other path', () => {
    expect(tokenOf('/')).toBe('');
    expect(tokenOf('/e/')).toBe('');
    expect(tokenOf('/e/a/b')).toBe('');
    expect(tokenOf('/x/abc')).toBe('');
  });
});
