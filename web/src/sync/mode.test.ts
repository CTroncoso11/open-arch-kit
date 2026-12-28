import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectMode, isCollab, useMode } from './mode';

const answer = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

afterEach(() => {
  vi.unstubAllGlobals();
  useMode.setState({ mode: undefined, google: false, guestDays: 7 });
});

describe('detectMode', () => {
  it('reads the collaborative server config', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => answer({ mode: 'cloud', google: true, guestDays: 7 })));
    await detectMode();
    expect(useMode.getState()).toMatchObject({ mode: 'cloud', google: true, guestDays: 7 });
    expect(isCollab()).toBe(true);
  });

  it('a 404 means the file server', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('No existe', { status: 404 })));
    await detectMode();
    expect(useMode.getState().mode).toBe('files');
    expect(isCollab()).toBe(false);
  });

  it('a network error or a bad answer means the file server', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
    await detectMode();
    expect(useMode.getState().mode).toBe('files');
    useMode.setState({ mode: undefined });
    vi.stubGlobal('fetch', vi.fn(async () => answer({ mode: 'other' })));
    await detectMode();
    expect(useMode.getState().mode).toBe('files');
  });
});
