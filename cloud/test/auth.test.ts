import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CloudApp } from '../src/app.js';
import type { Me } from '../src/auth/sessions.service.js';
import type { DocSummary } from '../src/docs/docs.service.js';
import type { FetchFn } from '../src/config.js';
import { Client, FLOW, fakeGoogle, jsonResponse, setCookies, signInWithGoogle, startApp } from './helpers.js';

let app: CloudApp | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

const gabriela: FetchFn = async (url) => {
  if (url.startsWith('https://oauth2.googleapis.com/token')) return jsonResponse({ access_token: 'token-de-prueba' });
  return jsonResponse({ sub: 'google-1', name: 'Gabriela', email: 'gabi@example.com', picture: 'https://example.com/g.png' });
};

describe('auth local', () => {
  it('config, me, login by name, logout', async () => {
    app = await startApp({ mode: 'local' });
    const c = new Client(app.url);
    expect(await c.json('GET', '/api/cloud/config')).toMatchObject({ mode: 'local', google: false, guestDays: 7, apps: false });
    expect(await c.status('GET', '/api/cloud/me')).toBe(401);
    const me = await c.json<Me>('POST', '/api/cloud/auth/local', { name: 'Ana' });
    expect(me).toMatchObject({ name: 'Ana', kind: 'local' });
    expect(await c.json<Me>('GET', '/api/cloud/me')).toEqual(me);
    const again = await new Client(app.url).json<Me>('POST', '/api/cloud/auth/local', { name: 'Ana' });
    expect(again.id).toBe(me.id);
    expect(await c.status('POST', '/api/cloud/auth/guest', {})).toBe(404);
    expect(await c.status('GET', '/api/cloud/auth/google')).toBe(404);
    expect(await c.status('POST', '/api/cloud/auth/local', { name: '  ' })).toBe(400);
    expect(await c.status('POST', '/api/cloud/auth/logout')).toBe(204);
    expect(await c.status('GET', '/api/cloud/me')).toBe(401);
  });
});

describe('auth cloud', () => {
  it('guest login; local login is not offered', async () => {
    app = await startApp({ mode: 'cloud' });
    const c = new Client(app.url);
    expect(await c.json('GET', '/api/cloud/config')).toMatchObject({ mode: 'cloud', google: false, guestDays: 7, apps: true });
    expect(await c.status('POST', '/api/cloud/auth/local', { name: 'Ana' })).toBe(404);
    expect(await c.json<Me>('POST', '/api/cloud/auth/guest', {})).toMatchObject({ name: expect.stringMatching(/^Invitado \d{1,2}$/), kind: 'guest' });
    const res = await new Client(app.url).send('POST', '/api/cloud/auth/guest', { name: 'Leo' });
    const cookie = setCookies(res)[0] ?? '';
    expect(cookie).toMatch(/^oak_session=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).not.toMatch(/Secure/i);
  });

  it('takes the session cookie of before the rename, and signing out ends it', async () => {
    app = await startApp({ mode: 'cloud' });
    const c = new Client(app.url);
    const me = await c.json<Me>('POST', '/api/cloud/auth/guest', { name: 'Leo' });
    const headers = { cookie: c.cookie.replace('oak_session=', 'dk_session=') };
    expect(headers.cookie).toMatch(/^dk_session=/);
    expect(await (await fetch(`${app.url}/api/cloud/me`, { headers })).json()).toEqual(me);
    const out = await fetch(`${app.url}/api/cloud/auth/logout`, { method: 'POST', headers });
    expect(setCookies(out).some((line) => line.startsWith('dk_session=;'))).toBe(true);
    expect((await fetch(`${app.url}/api/cloud/me`, { headers })).status).toBe(401);
  });

  it('Google sign-in keeps the guest documents so they can be claimed', async () => {
    app = await startApp({ mode: 'cloud', google: { clientId: 'id', clientSecret: 'secreto' }, fetch: gabriela, publicUrl: 'https://diagramas.example.com' });
    const c = new Client(app.url);
    expect(await c.json('GET', '/api/cloud/config')).toMatchObject({ google: true });
    await c.json('POST', '/api/cloud/auth/guest', { name: 'Invitada' });
    const { id } = await c.json<{ id: string }>('POST', '/api/cloud/docs', { title: 'Borrador', format: 'json', content: FLOW }, 201);
    expect(await c.status('POST', `/api/cloud/docs/${id}/claim`)).toBe(403);

    const start = await c.send('GET', '/api/cloud/auth/google');
    expect(start.status).toBe(302);
    const location = new URL(start.headers.get('location') ?? '');
    expect(location.origin).toBe('https://accounts.google.com');
    expect(location.searchParams.get('redirect_uri')).toBe('https://diagramas.example.com/api/cloud/auth/google/callback');
    const state = location.searchParams.get('state') ?? '';

    const forged = await c.send('GET', `/api/cloud/auth/google/callback?code=x&state=otro`);
    expect([forged.status, forged.headers.get('location')]).toEqual([302, '/?login=vencido']);
    const back = await c.send('GET', `/api/cloud/auth/google/callback?code=x&state=${state}`);
    expect(back.status).toBe(302);
    expect(back.headers.get('location')).toBe('/');
    expect(setCookies(back).join('\n')).toMatch(/Secure/i);
    expect(await c.json<Me>('GET', '/api/cloud/me')).toMatchObject({ name: 'Gabriela', kind: 'google', avatar: 'https://example.com/g.png' });

    const [listed] = await c.json<DocSummary[]>('GET', '/api/cloud/docs');
    expect(listed).toMatchObject({ id, role: 'edit' });
    expect(listed?.expiresAt).not.toBeNull();
    const claimed = await c.json<DocSummary>('POST', `/api/cloud/docs/${id}/claim`);
    expect(claimed).toMatchObject({ id, role: 'owner', expiresAt: null });
    expect(await c.status('POST', `/api/cloud/docs/${id}/claim`)).toBe(409);
  });
});

describe('Google sign-in', () => {
  const GOOGLE = { clientId: 'id', clientSecret: 's' };
  const callback = (c: Client, query: string): Promise<Response> => c.send('GET', `/api/cloud/auth/google/callback?${query}`);
  const landing = (res: Response): [number, string | null] => [res.status, res.headers.get('location')];

  it('uses PKCE: an S256 challenge in the authorize URL and its verifier, kept in an httpOnly cookie, on the code exchange', async () => {
    const exchanges: URLSearchParams[] = [];
    const google: FetchFn = async (url, init) => {
      if (url.startsWith('https://oauth2.googleapis.com/token')) exchanges.push(new URLSearchParams(String(init?.body ?? '')));
      return fakeGoogle(url, init);
    };
    app = await startApp({ mode: 'cloud', google: GOOGLE, fetch: google });
    const c = new Client(app.url);
    const start = await c.send('GET', '/api/cloud/auth/google');
    const authorize = new URL(start.headers.get('location') ?? '');
    expect(authorize.searchParams.get('code_challenge_method')).toBe('S256');
    expect(setCookies(start).find((line) => line.startsWith('oak_oauth_verifier='))).toMatch(/HttpOnly/i);

    const back = await callback(c, `code=ana&state=${authorize.searchParams.get('state') ?? ''}`);
    expect(landing(back)).toEqual([302, '/']);
    const verifier = exchanges[0]?.get('code_verifier') ?? '';
    expect(verifier).toMatch(/^[\w-]{43,128}$/);
    expect(createHash('sha256').update(verifier).digest('base64url')).toBe(authorize.searchParams.get('code_challenge'));
  });

  it('with PostHog, tells the panel that the account is new, and only the first time', async () => {
    const analytics = { key: 'phc_x', host: 'https://eu.i.posthog.com' };
    app = await startApp({ mode: 'cloud', google: GOOGLE, fetch: fakeGoogle, analytics });
    expect(await new Client(app.url).json('GET', '/api/cloud/config')).toMatchObject({ analytics });
    expect(landing(await signInWithGoogle(new Client(app.url), 'ana'))).toEqual([302, '/?signup=google']);
    expect(landing(await signInWithGoogle(new Client(app.url), 'ana'))).toEqual([302, '/']);
  });

  it('does not wait without an end for a Google that does not answer', async () => {
    const answer = Response.json({ access_token: 'ana' });
    for (const hangs of ['https://oauth2.googleapis.com/token', 'https://openidconnect.googleapis.com/v1/userinfo']) {
      const google: FetchFn = async (url, init) =>
        url === hangs ? new Promise((_ok, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('too long')))) : answer.clone();
      app = await startApp({ mode: 'cloud', google: GOOGLE, fetch: google });
      const limit = new AbortController();
      const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => {
        setTimeout(() => limit.abort(), 50);
        return limit.signal;
      });
      try {
        expect(landing(await signInWithGoogle(new Client(app.url), 'ana'))).toEqual([302, '/?login=error']);
        expect(timeout).toHaveBeenCalledWith(10_000);
      } finally {
        timeout.mockRestore();
      }
      await app.close();
    }
  }, 5000);

  it('makes one account for a person who comes in for the first time in several tabs at once', async () => {
    // Google answers all of them at the same moment.
    const waiting: (() => void)[] = [];
    const together: FetchFn = async (url, init) => {
      if (url.includes('userinfo')) {
        await new Promise<void>((ok) => {
          if (waiting.push(ok) === 6) for (const go of waiting) go();
        });
      }
      return fakeGoogle(url, init);
    };
    app = await startApp({ mode: 'cloud', google: GOOGLE, fetch: together });
    const tabs = Array.from({ length: 6 }, () => new Client(app?.url ?? ''));
    const landings = await Promise.all(tabs.map((tab) => signInWithGoogle(tab, 'ana')));
    expect(landings.map(landing)).toEqual(tabs.map(() => [302, '/']));
    const ids = await Promise.all(tabs.map(async (tab) => (await tab.json<Me>('GET', '/api/cloud/me')).id));
    expect(new Set(ids).size).toBe(1);
  });

  it('a callback without the verifier cookie does not sign in', async () => {
    app = await startApp({ mode: 'cloud', google: GOOGLE, fetch: fakeGoogle });
    const c = new Client(app.url);
    const start = await c.send('GET', '/api/cloud/auth/google');
    const state = new URL(start.headers.get('location') ?? '').searchParams.get('state') ?? '';
    const bare = new Client(app.url);
    const res = await bare.send('GET', `/api/cloud/auth/google/callback?code=ana&state=${state}`);
    expect(landing(res)).toEqual([302, '/?login=vencido']);
  });

  it('cancelling at Google, or any error it sends back, returns to the panel with the reason instead of JSON', async () => {
    app = await startApp({ mode: 'cloud', google: GOOGLE, fetch: fakeGoogle });
    const c = new Client(app.url);
    await c.send('GET', '/api/cloud/auth/google');
    expect(landing(await callback(c, 'error=access_denied&state=x'))).toEqual([302, '/?login=cancelado']);
    expect(c.cookie).not.toMatch(/oak_oauth/);
    expect(landing(await callback(c, 'error=server_error'))).toEqual([302, '/?login=error']);
    expect(landing(await signInWithGoogle(c, 'rechazado'))).toEqual([302, '/?login=error']);
    expect(await c.status('GET', '/api/cloud/me')).toBe(401);
  });
});
