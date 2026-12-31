import { auth } from '@modelcontextprotocol/sdk/client/auth.js';
import type { OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import { createHash } from 'node:crypto';
import { isNull, sql, type SQL } from 'drizzle-orm';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CloudApp } from '../src/app.js';
import { DEFAULT_LIMITS, resolveConfig, type CloudOptions } from '../src/config.js';
import { oauthClients } from '../src/db/schema.js';
import { ClientsService } from '../src/oauth/clients.service.js';
import { GrantsService, LOST_ANSWER_MS } from '../src/oauth/grants.service.js';
import { App, approve, CALLBACK, connectApp, openMcp, openRequest } from './app-client.js';
import { Client, fakeGoogle, googleUser, guest, startApp, until } from './helpers.js';

/** So many that no test meets one by chance. */
const MANY = { guestLoginsPerMinute: 1000, appRegistrationsPerMinute: 1000, appLoginsPerMinute: 1000, connectsPerMinute: 1000, appRequestsPerIp: 1000 };

let server: CloudApp;
let ana: Client;
let isShared = true;
const start = async (options: Partial<CloudOptions> = {}): Promise<void> => {
  server = await startApp({ mode: 'cloud', ...options, limits: { ...MANY, ...options.limits } });
};
/** A server only for this test. */
const restart = async (options: Partial<CloudOptions> = {}): Promise<void> => {
  await server.close();
  isShared = false;
  await start(options);
  if (options.mode !== 'local') ana = await guest(server.url, 'Ana');
};
beforeAll(() => start());
beforeEach(async () => {
  ana = await guest(server.url, 'Ana');
});
afterEach(async () => {
  if (isShared) return;
  await server.close();
  await start();
  isShared = true;
});
afterAll(() => server.close());

const VERIFIER = 'v'.repeat(43);
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');
const post = (path: string, fields: Record<string, string>): Promise<Response> => fetch(server.url + path, { method: 'POST', body: new URLSearchParams(fields) });
const refused = async (res: Response): Promise<unknown> => [res.status, ((await res.json()) as { error: string }).error];
const list = (token: string | undefined): Promise<Response> =>
  fetch(`${server.url}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(token !== undefined && { authorization: `Bearer ${token}` }) },
    body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}',
  });

const from = (ip: string): Record<string, string> => ({ 'x-forwarded-for': ip });
const askToRegister = (redirect_uris: string[] = [CALLBACK], headers: Record<string, string> = {}): Promise<Response> =>
  fetch(`${server.url}/oauth/register`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ client_name: 'Pruebas', redirect_uris }) });
const register = async (redirect_uris?: string[]): Promise<string> => ((await (await askToRegister(redirect_uris)).json()) as { client_id: string }).client_id;
const page = (client_id: string, change: Record<string, string | undefined> = {}): URL => {
  const url = new URL('/oauth/authorize', server.url);
  const fields = { client_id, redirect_uri: CALLBACK, response_type: 'code', code_challenge: CHALLENGE, code_challenge_method: 'S256', state: 'e1', resource: `${server.url}/mcp`, ...change };
  for (const [name, value] of Object.entries(fields)) if (value !== undefined) url.searchParams.set(name, value);
  return url;
};
const codeFor = async (clientId: string, change?: Record<string, string | undefined>): Promise<string> => (await approve(ana, page(clientId, change))).searchParams.get('code') ?? '';
const change = (client_id: string, code: string, fields: Record<string, string> = {}): Promise<Response> =>
  post('/oauth/token', { grant_type: 'authorization_code', client_id, code, redirect_uri: CALLBACK, code_verifier: VERIFIER, ...fields });
const refresh = (app: App, token = app.saved?.refresh_token ?? '', fields: Record<string, string> = {}): Promise<Response> =>
  post('/oauth/token', { grant_type: 'refresh_token', client_id: app.information?.client_id ?? '', refresh_token: token, ...fields });

describe('what an app reads before it asks', () => {
  it('is told where to go by a 401 whose document names exactly the address of the server', async () => {
    const res = await list(undefined);
    expect(res.status).toBe(401);
    const where = /resource_metadata="([^"]+)"/.exec(res.headers.get('www-authenticate') ?? '')?.[1] ?? '';
    expect(res.headers.get('www-authenticate')).toContain('scope="diagrams"');
    expect(await (await fetch(where)).json()).toMatchObject({ resource: `${server.url}/mcp`, authorization_servers: [server.url] });
    expect((await list('otro')).headers.get('www-authenticate')).toContain('invalid_token');
  });

  it('advertises PKCE, both ways to say who the app is, and who answers', async () => {
    const res = await fetch(`${server.url}/.well-known/oauth-authorization-server`);
    expect(await res.json()).toMatchObject({
      issuer: server.url,
      registration_endpoint: `${server.url}/oauth/register`,
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    });
  });

  it('is never a page of the editor', async () => {
    for (const path of ['/.well-known/openid-configuration', '/.well-known/x', '/oauth/x']) {
      const res = await fetch(server.url + path);
      expect([res.status, res.headers.get('content-type')]).toEqual([404, expect.stringContaining('json')]);
    }
  });

  it.each<[string, Partial<CloudOptions>]>([
    ['without workers', { mcp: { workers: 0 } }],
    ['without accounts', { mode: 'local' }],
  ])('is not there %s', async (_name, options) => {
    await restart(options);
    for (const path of ['/mcp', '/.well-known/oauth-protected-resource', '/oauth/authorize']) expect((await fetch(server.url + path)).status, path).toBe(404);
  });
});

describe('the whole way with the client of the MCP SDK', () => {
  it('registers the app, asks the person and lets it work', async () => {
    const client = await openMcp(server.url, await connectApp(ana));
    expect((await client.listTools()).tools.length).toBeGreaterThan(10);
    await client.close();
  });

  it('gives no secret to an app that asks for one, as Gemini may do, and works without it', async () => {
    const callback = 'https://oauth-redirect.googleusercontent.com/r/oak-project';
    const res = await fetch(`${server.url}/oauth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ client_name: 'Google', redirect_uris: [callback], token_endpoint_auth_method: 'client_secret_post', grant_types: ['authorization_code', 'refresh_token'] }),
    });
    const app = (await res.json()) as Record<string, unknown>;
    expect(res.status).toBe(201);
    expect(app).toMatchObject({ token_endpoint_auth_method: 'none', redirect_uris: [callback] });
    expect(app).not.toHaveProperty('client_secret');
  });

  it('knows an app by its document, without registering it, and takes any port of the computer', async () => {
    const id = 'https://apps.example/oauth/client.json';
    const readDocument = vi.fn(async () => ({
      text: JSON.stringify({ client_id: id, client_name: 'Claude Code', redirect_uris: ['http://localhost/callback', 'http://127.0.0.1/callback'], token_endpoint_auth_method: 'none' }),
      maxAgeMs: undefined,
    }));
    await restart({ readDocument });
    const app = new App('http://127.0.0.1:51234/callback', 'Otro nombre', id);
    await auth(app, { serverUrl: `${server.url}/mcp` });
    expect(app.information?.client_id).toBe(id);
    expect(await ana.json('GET', `/api/cloud/app-requests/${await openRequest(ana, app.asked ?? new URL('x:'))}`)).toEqual({ app: 'Claude Code', site: 'apps.example', returnsTo: '127.0.0.1:51234', isLocal: true });
    await connectApp(ana, app);
    expect((await list(app.saved?.access_token)).status).toBe(200);
    expect(readDocument).toHaveBeenCalledTimes(1);
  });

  it.each<[string, object | string]>([
    ['another id', { client_id: 'https://apps.example/other.json', redirect_uris: [CALLBACK] }],
    ['no way back', { client_id: 'https://apps.example/c.json', redirect_uris: ['myapp://x', 'http://apps.example/cb'] }],
    ['a secret', { client_id: 'https://apps.example/c.json', redirect_uris: [CALLBACK], token_endpoint_auth_method: 'client_secret_post' }],
    ['no JSON', '<html>'],
  ])('does not take a document with %s', async (_name, body) => {
    await restart({ readDocument: async () => ({ text: typeof body === 'string' ? body : JSON.stringify(body), maxAgeMs: undefined }) });
    expect((await ana.send('GET', page('https://apps.example/c.json').pathname + page('https://apps.example/c.json').search)).status).toBe(400);
  });
});

describe('the permission of the person', () => {
  it('shows who asks and where it goes, only to who is signed in', async () => {
    const id = await openRequest(ana, page(await register()));
    expect(await new Client(server.url).status('GET', `/api/cloud/app-requests/${id}`)).toBe(401);
    expect(await ana.json('GET', `/api/cloud/app-requests/${id}`)).toEqual({ app: 'Pruebas', returnsTo: 'localhost:33418', isLocal: true });
  });

  it('comes back with the code, the state and who answers', async () => {
    const back = await approve(ana, page(await register()));
    expect(back.href).toMatch(new RegExp(`^${CALLBACK}\\?code=[\\w-]{43}&state=e1&iss=`));
    expect(back.searchParams.get('iss')).toBe(server.url);
  });

  it('is asked once: neither a yes nor a no can be given again', async () => {
    const id = await openRequest(ana, page(await register()));
    const { redirect } = await ana.json<{ redirect: string }>('DELETE', `/api/cloud/app-requests/${id}`);
    expect(Object.fromEntries(new URL(redirect).searchParams)).toEqual({ error: 'access_denied', state: 'e1', iss: server.url });
    expect(await ana.status('POST', `/api/cloud/app-requests/${id}/approve`)).toBe(404);
  });

  it('is not given by a token or by a page of another site', async () => {
    const id = await openRequest(ana, page(await register()));
    const { token } = await ana.json<{ token: string }>('POST', '/api/cloud/tokens', { name: 'x' }, 201);
    const url = `${server.url}/api/cloud/app-requests/${id}/approve`;
    expect((await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${token}` } })).status).toBe(403);
    expect((await fetch(url, { method: 'POST', headers: { cookie: ana.cookie, origin: 'https://evil.example' } })).status).toBe(403);
  });

  it('is not given by a guest where there are lasting accounts', async () => {
    await restart({ google: { clientId: 'g', clientSecret: 's' }, fetch: fakeGoogle });
    const [clientId, eva] = [await register(), await googleUser(server.url, 'eva')];
    const id = await openRequest(ana, page(clientId));
    expect(await ana.status('POST', `/api/cloud/app-requests/${id}/approve`)).toBe(403);
    expect(await eva.status('POST', `/api/cloud/app-requests/${id}/approve`)).toBe(200);
  });
});

describe('a wrong request', () => {
  it.each<[string, string]>([
    ['another path', 'http://localhost:33418/other'],
    ['another host', 'https://evil.example/callback'],
    ['an address that starts the same', `${CALLBACK}.evil.example`],
    ['a user before the host', 'http://localhost:33418@evil.example/callback'],
    ['another query', `${CALLBACK}?x=1`],
  ])('with %s stays here', async (_name, redirect_uri) => {
    const url = page(await register(), { redirect_uri });
    const res = await ana.send('GET', url.pathname + url.search);
    expect([res.status, res.headers.get('location')]).toEqual([400, null]);
    expect(await res.text()).not.toContain('evil.example');
  });

  it('with a state that cannot go back whole stays here, and one as long as it can be goes back', async () => {
    const id = await register();
    const long = page(id, { state: 'x'.repeat(4001) });
    const twice = page(id);
    twice.searchParams.append('state', 'e2');
    for (const url of [long, twice]) {
      const res = await ana.send('GET', url.pathname + url.search);
      expect([res.status, res.headers.get('location')]).toEqual([400, null]);
      expect(await res.text()).toContain('invalid_request');
    }
    expect((await approve(ana, page(id, { state: 'x'.repeat(4000) }))).searchParams.get('state')).toHaveLength(4000);
    expect((await approve(ana, page(id, { state: '' }))).searchParams.has('state')).toBe(false);
  });

  it('of an unknown app stays here', async () => {
    const url = page('app_nadie');
    expect((await ana.send('GET', url.pathname + url.search)).status).toBe(400);
  });

  it.each<[string, Record<string, string | undefined>, string]>([
    ['no PKCE', { code_challenge: undefined }, 'invalid_request'],
    ['plain PKCE', { code_challenge_method: 'plain' }, 'invalid_request'],
    ['another answer', { response_type: 'token' }, 'unsupported_response_type'],
    ['another server', { resource: 'https://other.example/mcp' }, 'invalid_target'],
  ])('with %s goes back with the reason only to an app that this person let in', async (_name, wrong, error) => {
    const app = await connectApp(ana);
    const url = page(app.information?.client_id ?? '', wrong);
    const back = new URL((await ana.send('GET', url.pathname + url.search)).headers.get('location') ?? '');
    expect(Object.fromEntries(back.searchParams)).toEqual({ error, state: 'e1', iss: server.url });
    for (const stranger of [new Client(server.url), await guest(server.url, 'Beto')]) {
      const res = await stranger.send('GET', url.pathname + url.search);
      expect([res.status, res.headers.get('location')]).toEqual([400, null]);
      expect(await res.text()).toContain(error);
    }
  });

  it('never sends a person to the address of an app that nobody let in', async () => {
    const evil = 'https://evil.example/x';
    const document = 'https://evil.example/client.json';
    await restart({ readDocument: async () => ({ text: JSON.stringify({ client_id: document, redirect_uris: [evil] }), maxAgeMs: undefined }) });
    for (const client_id of [await register([evil]), document]) {
      const res = await ana.send('GET', `/oauth/authorize?${new URLSearchParams({ client_id, redirect_uri: evil })}`);
      expect([res.status, res.headers.get('location')]).toEqual([400, null]);
      expect(await res.text()).not.toContain('evil.example');
    }
  });

  it.each<[string, Record<string, string>, string, string]>([
    ['the browser', { 'accept-language': 'en-US,en;q=0.9' }, 'en', 'could not be connected'],
    ['the browser, which prefers one', { 'accept-language': 'fr, en;q=0.5, es-CL;q=0.8' }, 'es', 'No se pudo conectar'],
    ['the editor before the browser', { cookie: 'oak-lang=es', 'accept-language': 'en' }, 'es', 'No se pudo conectar'],
    ['the editor when it has none of the browser', { 'accept-language': 'fr' }, 'en', 'could not be connected'],
  ])('is told in the language of %s', async (_name, headers, lang, title) => {
    const text = await (await fetch(`${server.url}/oauth/authorize?x=1`, { headers })).text();
    expect(text).toContain(`<html lang="${lang}">`);
    expect(text).toContain(title);
  });

  it.each([
    [['http://evil.example/cb']],
    [['javascript:alert(1)']],
    [['https://a.example/#x']],
    [[]],
    [Array.from({ length: 9 }, (_, i) => `https://a.example/${i}`)],
    [[`https://a.example/${'x'.repeat(300)}`]],
  ])('does not register %j', async (redirect_uris) => {
    expect((await askToRegister(redirect_uris)).status).toBe(400);
  });
});

describe('the apps that register themselves', () => {
  it.each<[string, string[], string[]?]>([
    ['Claude', ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback']],
    ['ChatGPT', ['https://chatgpt.com/connector_platform_oauth_redirect', 'https://chatgpt.com/connector/oauth/abcdefghijkl']],
    ['Codex', ['http://127.0.0.1:51234/callback']],
    ['Gemini CLI', ['http://localhost:7777/oauth/callback']],
    ['VS Code', ['https://insiders.vscode.dev/redirect', 'https://vscode.dev/redirect', 'http://localhost/', 'http://127.0.0.1/', 'http://localhost:33418/', 'http://127.0.0.1:33418/']],
    [
      'Cursor, without the address that only its own program opens',
      ['cursor://anysphere.cursor-mcp/oauth/callback', 'https://www.cursor.com/agents/mcp/oauth/callback', 'http://localhost:8787/callback'],
      ['https://www.cursor.com/agents/mcp/oauth/callback', 'http://localhost:8787/callback'],
    ],
  ])('have room for the addresses of %s', async (_name, sent, kept = sent) => {
    const res = await askToRegister(sent);
    expect([res.status, await res.json()]).toEqual([201, expect.objectContaining({ redirect_uris: kept })]);
  });

  it('are read once when many ask at once, and one that gives nothing is not asked again right away', async () => {
    const asked: string[] = [];
    const readDocument = async (id: string): Promise<{ text: string; maxAgeMs: undefined }> => {
      asked.push(id);
      await new Promise((ok) => setTimeout(ok, 20));
      if (id.endsWith('/none.json')) throw new Error('no answer');
      return { text: JSON.stringify({ client_id: id, redirect_uris: [CALLBACK] }), maxAgeMs: undefined };
    };
    const clients = new ClientsService(server.db, resolveConfig({ mode: 'cloud', readDocument }));
    const id = 'https://apps.example/one.json';
    const found = await Promise.all(Array.from({ length: 40 }, () => clients.find(id)));
    expect(asked).toEqual([id]);
    expect(found.every((client) => client?.id === id)).toBe(true);

    const none = 'https://apps.example/none.json';
    const now = Date.now();
    for (let i = 0; i < 5; i++) expect(await clients.find(none, now + i)).toBeUndefined();
    expect(asked).toEqual([id, none]);
    await clients.find(none, now + 61_000);
    expect(asked).toHaveLength(3);
  });

  it('make this server ask one site only some times in a minute, and keep the first ones of a long list', async () => {
    let reads = 0;
    const readDocument = async (id: string): Promise<{ text: string; maxAgeMs: undefined }> => {
      reads += 1;
      return { text: JSON.stringify({ client_id: id, redirect_uris: [CALLBACK] }), maxAgeMs: undefined };
    };
    const clients = new ClientsService(server.db, resolveConfig({ mode: 'cloud', readDocument }));
    for (let i = 0; i < 100; i++) await clients.find(`https://one.example/${i}.json`);
    expect(reads).toBe(30);
    expect((await clients.find('https://two.example/a.json'))?.id).toBe('https://two.example/a.json');
    expect((await clients.find('https://one.example/0.json'))?.id).toBe('https://one.example/0.json');
    expect(reads).toBe(31);
  });

  it('and wait for a first person are so many in all, and the oldest gives its place, without harm to the ones in use', async () => {
    await restart({ limits: { unusedApps: 2 } });
    const app = await connectApp(ana);
    const waiting = [await register(), await register(), await register()];
    expect((await refresh(app)).status).toBe(200);
    await openRequest(ana, page(app.information?.client_id ?? ''));
    const first = page(waiting[0] ?? '');
    expect((await ana.send('GET', first.pathname + first.search)).status).toBe(400);
    await approve(ana, page(waiting[1] ?? ''));
    expect((await askToRegister()).status).toBe(201);
  });

  it('of a flood from a few networks give their places, and the one of somebody else stays', async () => {
    await restart({ trustProxy: 1, limits: { unusedApps: 6 } });
    const waiting = async (): Promise<string[]> => (await server.db.select({ id: oauthClients.id }).from(oauthClients).where(isNull(oauthClients.usedAt))).map(({ id }) => id);
    const mine = ((await (await askToRegister(undefined, from('203.0.113.9'))).json()) as { client_id: string }).client_id;
    for (let i = 0; i < 40; i++) expect((await askToRegister(undefined, from(`2001:db8:${i % 3}::${i}`))).status).toBe(201);
    expect(await waiting()).toContain(mine);
    expect(await waiting()).toHaveLength(6);
  });

  it('are still counted after a restart', async () => {
    const dataDir = await mkdtemp(join(tmpdir(), 'oak-apps-'));
    try {
      await restart({ dataDir, limits: { unusedApps: 1 } });
      await register();
      await restart({ dataDir, limits: { unusedApps: 1 } });
      await register();
      expect(await server.db.$count(oauthClients)).toBe(1);
    } finally {
      await restart();
      await rm(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    }
  });

  it('are so many from one address, and those that somebody let in do not count', async () => {
    await restart({ trustProxy: 1, limits: { unusedAppsPerIp: 2 } });
    const ask = async (ip: string): Promise<number> => (await askToRegister(undefined, from(ip))).status;
    expect([await ask('2001:db8:1:2::1'), await ask('2001:db8:1:2::2'), await ask('2001:db8:1:2:3::3'), await ask('2001:db8:1:3::1')]).toEqual([201, 201, 429, 201]);
    for (let i = 0; i < 3; i++) await connectApp(ana);
  });

  it('go after a day if nobody let them in, and after 90 days without any account', async () => {
    await restart();
    const ids = async (): Promise<string[]> => ((await server.db.execute(sql`select id from oauth_clients`)) as { rows: { id: string }[] }).rows.map(({ id }) => id).sort();
    const age = (id: string, days: number): Promise<unknown> =>
      server.db.execute(sql`update oauth_clients set created_at = now() - make_interval(days => ${days}), used_at = case when used_at is null then null else now() - make_interval(days => ${days}) end where id = ${id}`);
    const [fresh, forgotten] = [await register(), await register()];
    const [kept, left, old] = [await connectApp(ana), await connectApp(ana), await connectApp(ana)];
    const idOf = (app: App): string => app.information?.client_id ?? '';
    for (const app of [left, old]) await post('/oauth/revoke', { token: app.saved?.refresh_token ?? '', client_id: idOf(app) });
    await age(forgotten, 2);
    await age(idOf(left), 80);
    for (const app of [kept, old]) await age(idOf(app), 100);
    await server.cleanup.run();
    expect(await ids()).toEqual([fresh, idOf(kept), idOf(left)].sort());
    // The days count from the last time that an account had it, not from the first.
    await post('/oauth/revoke', { token: kept.saved?.refresh_token ?? '', client_id: idOf(kept) });
    await server.cleanup.run();
    expect(await ids()).toContain(idOf(kept));
  });
});

describe('the requests that wait for a person', () => {
  const ask = (clientId: string, ip: string): Promise<Response> => {
    const url = page(clientId);
    return fetch(url, { redirect: 'manual', headers: from(ip) });
  };
  const idOf = (res: Response): string => (res.headers.get('location') ?? '').split('/#/a/')[1] ?? '';

  it('are so many from one address, and an answer gives the place back', async () => {
    await restart({ trustProxy: 1, limits: { appRequestsPerIp: 2 } });
    const id = await register();
    const [first, second, third, other] = [await ask(id, '2001:db8:1:2::1'), await ask(id, '2001:db8:1:2::2'), await ask(id, '2001:db8:1:2::3'), await ask(id, '203.0.113.7')];
    expect([first, second, third, other].map(({ status }) => status)).toEqual([302, 302, 429, 302]);
    await ana.json('DELETE', `/api/cloud/app-requests/${idOf(first)}`);
    expect((await ask(id, '2001:db8:1:2::3')).status).toBe(302);
  });

  it('and the new apps are so many from one /48, however many networks it has', async () => {
    await restart({ trustProxy: 1, limits: { appRequestsPerSite: 2, unusedAppsPerSite: 2 } });
    const id = await register();
    const statuses = async (send: (ip: string) => Promise<Response>): Promise<number[]> => {
      const all: number[] = [];
      for (const ip of ['2001:db8:1:2::1', '2001:db8:1:3::1', '2001:db8:1:4::1', '2001:db8:2:2::1']) all.push((await send(ip)).status);
      return all;
    };
    expect(await statuses((ip) => ask(id, ip))).toEqual([302, 302, 429, 302]);
    expect(await statuses((ip) => askToRegister(undefined, from(ip)))).toEqual([201, 201, 429, 201]);
  });

  it('have room for a class that connects at the same time from one address', async () => {
    await restart({ trustProxy: 1, limits: DEFAULT_LIMITS });
    const ids = await Promise.all(Array.from({ length: 50 }, async () => ((await (await askToRegister(undefined, from('203.0.113.7'))).json()) as { client_id: string }).client_id));
    const asked = await Promise.all(ids.map((id) => ask(id, '203.0.113.7')));
    expect(asked.filter(({ status }) => status !== 302)).toEqual([]);
  });

  it('are never lost because a stranger asks for many', async () => {
    await restart({ trustProxy: 1, limits: { appRequests: 3, appRequestsPerIp: 1 } });
    const id = await register();
    const mine = idOf(await ask(id, '203.0.113.7'));
    const others: number[] = [];
    for (let i = 1; i <= 5; i++) others.push((await ask(id, `198.51.100.${i}`)).status);
    expect(others).toEqual([302, 302, 429, 429, 429]);
    expect(await ana.status('POST', `/api/cloud/app-requests/${mine}/approve`)).toBe(200);
  });

  it('make room for others after ten minutes', async () => {
    await restart({ limits: { appRequests: 1 } });
    const id = await register();
    expect([(await ask(id, '')).status, (await ask(id, '')).status]).toEqual([302, 429]);
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 10 * 60_000 + 1);
    try {
      expect((await ask(id, '')).status).toBe(302);
    } finally {
      vi.restoreAllMocks();
    }
  });
});

describe('the code', () => {
  it.each<[string, Record<string, string>]>([
    ['the proof of another', { code_verifier: 'x'.repeat(43) }],
    ['another way back', { redirect_uri: 'http://localhost:1/callback' }],
    ['another app', { client_id: 'app_otra' }],
  ])('gives nothing with %s', async (_name, wrong) => {
    const id = await register();
    expect(await refused(await change(id, await codeFor(id), wrong))).toEqual([400, 'invalid_grant']);
  });

  it('works once, and a copy of it puts the app out', async () => {
    const id = await register();
    const code = await codeFor(id);
    const tokens = (await (await change(id, code)).json()) as { access_token: string };
    expect((await list(tokens.access_token)).status).toBe(200);
    expect(await refused(await change(id, code))).toEqual([400, 'invalid_grant']);
    expect((await list(tokens.access_token)).status).toBe(401);
  });

  it('puts the app out also when the copy comes while the first one still gets its tokens', async () => {
    const id = await register();
    const code = await codeFor(id);
    const create = GrantsService.prototype.create;
    let copy: Promise<unknown> | undefined;
    vi.spyOn(GrantsService.prototype, 'create').mockImplementation(async function (this: GrantsService, ...args) {
      const made = await create.apply(this, args);
      copy = change(id, code).then(refused);
      await copy;
      return made;
    });
    try {
      expect(await refused(await change(id, code))).toEqual([400, 'invalid_grant']);
      expect(await copy).toEqual([400, 'invalid_grant']);
      expect(await ana.json('GET', '/api/cloud/tokens')).toEqual([]);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('lasts a minute', async () => {
    const id = await register();
    const code = await codeFor(id);
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 61_000);
    try {
      expect(await refused(await change(id, code))).toEqual([400, 'invalid_grant']);
    } finally {
      vi.restoreAllMocks();
    }
  });
});

describe('the tokens', () => {
  const tokensOf = async (res: Response): Promise<{ access_token: string; refresh_token: string }> => (await res.json()) as { access_token: string; refresh_token: string };
  const rowsOf = async (query: SQL): Promise<unknown> => ((await server.db.execute(query)) as { rows: unknown[] }).rows;
  const age = (seconds: number): Promise<unknown> => server.db.execute(sql`update oauth_tokens set used_at = used_at - make_interval(secs => ${seconds})`);

  it('are kept only as hashes', async () => {
    await restart();
    const app = await connectApp(ana);
    const rows = await rowsOf(sql`select hash, kind from oauth_tokens order by kind`);
    const hash = (token = ''): string => createHash('sha256').update(token).digest('hex');
    expect(rows).toEqual([
      { hash: hash(app.saved?.access_token), kind: 'access' },
      { hash: hash(app.saved?.refresh_token), kind: 'refresh' },
    ]);
  });

  it('are changed each time, and an old one seen later puts the app out', async () => {
    const app = await connectApp(ana);
    const next = await tokensOf(await refresh(app));
    expect(next.refresh_token).not.toBe(app.saved?.refresh_token);
    expect((await list(next.access_token)).status).toBe(200);
    await age(LOST_ANSWER_MS / 1000 + 1);
    expect(await refused(await refresh(app))).toEqual([400, 'invalid_grant']);
    expect((await list(next.access_token)).status).toBe(401);
    expect(await ana.json('GET', '/api/cloud/tokens')).toEqual([]);
  });

  it('come again also much later, if nobody ever used the ones of the lost answer', async () => {
    const app = await connectApp(ana);
    const lost = await tokensOf(await refresh(app));
    await age(8 * 3600);
    // The access token of the lost answer has expired and is gone; that says nothing of whether it arrived.
    await server.db.execute(sql`update oauth_tokens set expires_at = now() - interval '1 minute' where kind = 'access'`);
    await server.cleanup.run();
    const next = await tokensOf(await refresh(app));
    expect(next.refresh_token).not.toBe(lost.refresh_token);
    expect((await refresh(app)).status).toBe(200);
    expect((await list(next.access_token)).status).toBe(200);
    // Somebody had that answer after all: two have the line.
    expect(await refused(await refresh(app, lost.refresh_token))).toEqual([400, 'invalid_grant']);
    expect((await list(next.access_token)).status).toBe(401);
  });

  it('come again only once when several ask much later at the same moment', async () => {
    const app = await connectApp(ana);
    await refresh(app);
    await age(LOST_ANSWER_MS / 1000 + 1);
    const tabs = await Promise.all((await Promise.all(Array.from({ length: 6 }, () => refresh(app)))).map(tokensOf));
    expect(new Set(tabs.map(({ refresh_token }) => refresh_token)).size).toBe(1);
    expect((await list(tabs[0]?.access_token)).status).toBe(200);
  });

  it('come again the same when the answer was lost, so there is one line of them and not two', async () => {
    const app = await connectApp(ana);
    const first = await tokensOf(await refresh(app));
    await age(LOST_ANSWER_MS / 1000 - 10);
    const again = (await (await refresh(app)).json()) as OAuthTokens;
    expect(again).toMatchObject({ access_token: first.access_token, refresh_token: first.refresh_token });
    expect(again.expires_in).toBeGreaterThan(3500);
    expect(again.expires_in).toBeLessThanOrEqual(3550);
    expect(await rowsOf(sql`select kind from oauth_tokens t join oauth_grants g on g.id = t.grant_id where g.client_id = ${app.information?.client_id ?? ''} order by kind`)).toEqual([{ kind: 'access' }, { kind: 'access' }, { kind: 'refresh' }, { kind: 'refresh' }]);
  });

  it('are the same for the tabs that ask at the same moment, and all of them stay in', async () => {
    const app = await connectApp(ana);
    const tabs = await Promise.all((await Promise.all(Array.from({ length: 8 }, () => refresh(app)))).map(tokensOf));
    expect(new Set(tabs.map(({ access_token }) => access_token)).size).toBe(1);
    expect(new Set(tabs.map(({ refresh_token }) => refresh_token)).size).toBe(1);
    await age(LOST_ANSWER_MS / 1000 + 1);
    const next = await tokensOf(await refresh(app, tabs[7]?.refresh_token));
    expect((await list(next.access_token)).status).toBe(200);
  });

  it.each([['the thief', 'the owner'], ['the owner', 'the thief']])('in two hands put the app out: %s renews first, %s later', async () => {
    const app = await connectApp(ana);
    const [one, other] = [await tokensOf(await refresh(app)), await tokensOf(await refresh(app))];
    await age(LOST_ANSWER_MS / 1000 + 1);
    const ahead = await tokensOf(await refresh(app, one.refresh_token));
    expect((await list(ahead.access_token)).status).toBe(200);
    await age(LOST_ANSWER_MS / 1000 + 1);
    expect(await refused(await refresh(app, other.refresh_token))).toEqual([400, 'invalid_grant']);
    expect((await list(ahead.access_token)).status).toBe(401);
    expect(await refused(await refresh(app, ahead.refresh_token))).toEqual([400, 'invalid_grant']);
  });

  it('cannot be worked out from an old one, not even with a copy of the database', async () => {
    await restart();
    const app = await connectApp(ana);
    await refresh(app);
    expect(await rowsOf(sql`select 1 as kept from oauth_tokens where seed is not null`)).toHaveLength(1);
    await age(LOST_ANSWER_MS / 1000 + 1);
    await server.cleanup.run();
    expect(await rowsOf(sql`select 1 as kept from oauth_tokens where seed is not null`)).toEqual([]);
  });

  it('are only for their app, their server and their use', async () => {
    const app = await connectApp(ana);
    expect(await refused(await refresh(app, undefined, { client_id: 'app_otra' }))).toEqual([400, 'invalid_grant']);
    expect(await refused(await refresh(app, undefined, { resource: 'https://other.example/mcp' }))).toEqual([400, 'invalid_target']);
    expect(await refused(await refresh(app, app.saved?.access_token))).toEqual([400, 'invalid_grant']);
    expect((await list(app.saved?.refresh_token)).status).toBe(401);
    await server.db.execute(sql`update oauth_grants set resource = 'https://other.example/mcp'`);
    expect((await list(app.saved?.access_token)).status).toBe(401);
  });

  it('expire, and the app renews them by itself', async () => {
    const app = await connectApp(ana);
    const first = app.saved?.access_token;
    await server.db.execute(sql`update oauth_tokens set expires_at = now() - interval '1 second' where kind = 'access'`);
    expect((await list(first)).status).toBe(401);
    const client = await openMcp(server.url, app);
    expect((await client.listTools()).tools.length).toBeGreaterThan(10);
    expect(app.saved?.access_token).not.toBe(first);
    await client.close();
  });

  it('given back by the app put it out, and an unknown one gets the same answer', async () => {
    const app = await connectApp(ana);
    const give = (token: string, client_id = app.information?.client_id ?? ''): Promise<Response> => post('/oauth/revoke', { token, client_id });
    expect((await give(app.saved?.refresh_token ?? '', 'app_otra')).status).toBe(200);
    expect((await list(app.saved?.access_token)).status).toBe(200);
    expect((await give('nada')).status).toBe(200);
    expect((await give(app.saved?.refresh_token ?? '')).status).toBe(200);
    expect((await list(app.saved?.access_token)).status).toBe(401);
  });

  it('that nobody can renew go with the app', async () => {
    await restart();
    await connectApp(ana);
    await server.cleanup.run();
    expect(await ana.json('GET', '/api/cloud/tokens')).toHaveLength(1);
    await server.db.execute(sql`update oauth_tokens set expires_at = now() - interval '1 second'`);
    await server.cleanup.run();
    expect(await ana.json('GET', '/api/cloud/tokens')).toEqual([]);
  });
});

describe('what an app cannot do', () => {
  it('send other kinds of request', async () => {
    expect(await refused(await post('/oauth/token', { grant_type: 'password' }))).toEqual([400, 'unsupported_grant_type']);
    expect(await refused(await post('/oauth/token', { client_id: 'a' }))).toEqual([400, 'invalid_request']);
    expect(await refused(await fetch(`${server.url}/oauth/token`, { method: 'POST', body: new URLSearchParams([['grant_type', 'refresh_token'], ['client_id', 'a'], ['client_id', 'b'], ['refresh_token', 'x']]) }))).toEqual([400, 'invalid_request']);
  });

  it('hold the server with a form of very many fields', async () => {
    const start = performance.now();
    await fetch(`${server.url}/oauth/token`, { method: 'POST', body: new URLSearchParams(Array.from({ length: 80_000 }, (_, i): [string, string] => [i.toString(36), ''])) });
    expect(performance.now() - start).toBeLessThan(4000);
  });

  it('send too much, a list of requests, or open a stream', async () => {
    const { saved } = await connectApp(ana);
    const headers = { authorization: `Bearer ${saved?.access_token}`, 'content-type': 'application/json' };
    const send = (body: string): Promise<Response> => fetch(`${server.url}/mcp`, { method: 'POST', headers, body });
    expect((await send(JSON.stringify({ x: 'a'.repeat(1024 * 1024) }))).status).toBe(413);
    expect((await send('[{"jsonrpc":"2.0","id":1,"method":"ping"}]')).status).toBe(400);
    expect((await send('{"jsonrpc":"2.0","method":"notifications/initialized"}')).status).toBe(202);
    const stream = await fetch(`${server.url}/mcp`, { headers });
    expect([stream.status, stream.headers.get('allow')]).toEqual([405, 'POST']);
  });

  it('ask without an end', async () => {
    await restart({ limits: { mcpPerMinute: 2, appRegistrationsPerMinute: 1 } });
    const { saved } = await connectApp(ana);
    const answers = [await list(saved?.access_token), await list(saved?.access_token), await list(saved?.access_token)];
    expect(answers.map(({ status }) => status)).toEqual([200, 200, 429]);
    expect(answers[2]?.headers.get('retry-after')).toBe('60');
    expect(await refused(await askToRegister())).toEqual([429, 'temporarily_unavailable']);
  });

  it('leave a token, a code or a text of the person in the logs', async () => {
    const dataDir = await mkdtemp(join(tmpdir(), 'oak-mcp-'));
    const { DATABASE_URL: _url, ...env } = process.env;
    const isBun = process.versions.bun !== undefined;
    const child = spawn(process.execPath, [...(isBun ? [] : ['--import', 'tsx']), 'src/main.ts'], {
      cwd: fileURLToPath(new URL('../', import.meta.url)),
      env: { ...env, OAK_MODE: 'cloud', HOST: '127.0.0.1', PORT: '0', OAK_DATA_DIR: dataDir, MCP_WORKERS: '1' },
    });
    let said = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (piece: Buffer) => (said += piece.toString()));
    try {
      await until(() => said.includes(' en http'), 25_000);
      const url = /en (http\S+)/.exec(said)?.[1] ?? '';
      const app = await connectApp(await guest(url, 'Ana'));
      const client = await openMcp(url, app);
      await client.callTool({ name: 'cloud_read_doc', arguments: { id: 'nada' } });
      await client.callTool({ name: 'cloud_create_doc', arguments: { title: 'secreto-1', text: 'esto no es nada' } });
      await client.close();
      for (const token of [app.saved?.refresh_token ?? '', 'oakr_mentira']) {
        await fetch(`${url}/oauth/token`, { method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: token, client_id: app.information?.client_id ?? '' }) });
      }
      expect(said).not.toMatch(/oak[mr]_|Bearer|code=|secreto-1/);
    } finally {
      const gone = new Promise((done) => child.once('exit', done));
      child.kill();
      await gone;
      await rm(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    }
  });
});
