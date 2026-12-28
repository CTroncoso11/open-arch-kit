// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import { createFree } from './convert';

function serverWith(taken: readonly string[], fail?: number) {
  const writes: string[] = [];
  const fetchMock = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const body: unknown = JSON.parse(String(init?.body));
    const file = typeof body === 'object' && body !== null && 'file' in body && typeof body.file === 'string' ? body.file : '';
    writes.push(file);
    if (fail !== undefined) return new Response(JSON.stringify({ error: 'disco lleno' }), { status: fail });
    if (taken.includes(file)) return new Response(JSON.stringify({ error: `Ya existe ${file}.` }), { status: 409 });
    return new Response(JSON.stringify({ ok: true }));
  });
  vi.stubGlobal('fetch', fetchMock);
  return { writes, fetchMock };
}

afterEach(() => vi.unstubAllGlobals());

describe('createFree', () => {
  it('writes the first name when it is free, with create: true', async () => {
    const { writes, fetchMock } = serverWith([]);
    expect(await createFree('dir/demo', '.oak', 'flow\n')).toBe('dir/demo.oak');
    expect(writes).toEqual(['dir/demo.oak']);
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({ file: 'dir/demo.oak', text: 'flow\n', create: true });
  });

  it('on 409 tries demo-2, demo-3, … until one is free', async () => {
    const { writes } = serverWith(['demo.oak', 'demo-2.oak']);
    expect(await createFree('demo', '.oak', 'x')).toBe('demo-3.oak');
    expect(writes).toEqual(['demo.oak', 'demo-2.oak', 'demo-3.oak']);
  });

  it('other errors stop at once', async () => {
    const { writes } = serverWith([], 500);
    await expect(createFree('demo', '.json', '{}')).rejects.toMatchObject({ status: 500, message: 'disco lleno' });
    expect(writes).toEqual(['demo.json']);
  });

  it('gives up after 100 taken names', async () => {
    serverWith(Array.from({ length: 100 }, (_, i) => (i === 0 ? 'a.oak' : `a-${i + 1}.oak`)));
    await expect(createFree('a', '.oak', '')).rejects.toBeInstanceOf(ApiError);
  });
});
