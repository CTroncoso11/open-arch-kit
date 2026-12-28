import { createHash } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { CONNECTION_LOST, ConnectorLinkSchema, type ConnectorLink, type SendTarget } from '../../src/cloud-api.js';
import { cloudTexts } from '../../src/i18n/cloud.js';
import type { CloudApp } from '../src/app.js';
import type { CloudOptions, FetchFn, NotionConfig } from '../src/config.js';
import { SecretBox } from '../src/connections/secret-box.js';
import { connections, users } from '../src/db/schema.js';
import { Client, createDoc, fakeGoogle, googleUser, guest, setCookies, startApp, until } from './helpers.js';

const KEY = Buffer.alloc(32, 7);
const NOTION: NotionConfig = {
  clientId: 'notion-id-de-prueba',
  clientSecret: 'notion-secreto-de-prueba',
  secretsKey: KEY,
};
const TARGET_ID = '11111111-1111-1111-1111-111111111111';
const OTHER_TARGET_ID = '22222222-2222-2222-2222-222222222222';

let app: CloudApp | undefined;

afterEach(async () => {
  vi.restoreAllMocks();
  await app?.close();
  app = undefined;
});

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const parseBody = (body: BodyInit | null | undefined): unknown => {
  if (typeof body !== 'string') return undefined;
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
};

interface NotionCall {
  method: string;
  url: URL;
  headers: Headers;
  body: Record<string, unknown> | null;
}

const statusJson = (body: unknown, status: number, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

/** A Notion stand-in: OAuth, revoke, search and block append, with the calls recorded. */
class FakeNotion {
  readonly calls: NotionCall[] = [];
  grant: { access: string; refresh: string | null; workspace: string | null } = { access: 'access-1', refresh: 'refresh-1', workspace: 'Estudio' };
  validAccess = 'access-1';
  validRefresh = 'refresh-1';
  pages: unknown[] = [
    {
      id: TARGET_ID,
      properties: { Nombre: { type: 'title', title: [{ plain_text: 'Pedidos' }] } },
      icon: { type: 'emoji', emoji: '📦' },
      url: 'https://www.notion.so/pedidos',
      in_trash: false,
    },
    {
      id: OTHER_TARGET_ID,
      properties: { title: { type: 'title', title: [{ plain_text: 'Sin ' }, { plain_text: 'título' }] } },
      icon: { type: 'external', external: { url: 'https://example.com/i.png' } },
      url: 'http://inseguro.example/pagina',
      in_trash: false,
    },
    {
      id: '33333333-3333-3333-3333-333333333333',
      properties: { title: { type: 'title', title: [{ plain_text: 'Papelera' }] } },
      icon: null,
      url: 'https://www.notion.so/papelera',
      in_trash: true,
    },
    { id: 42, properties: null },
    {
      id: '44444444-4444-4444-4444-444444444444',
      properties: { title: { type: 'title', title: [] } },
      icon: null,
      url: null,
      in_trash: false,
    },
  ];
  exchangeHandler?: (call: NotionCall) => Response | Promise<Response>;
  refreshHandler?: (call: NotionCall) => Response | Promise<Response>;
  searchHandler?: (call: NotionCall) => Response | Promise<Response>;
  appendHandler?: (call: NotionCall) => Response | Promise<Response>;
  revokeHandler?: (call: NotionCall) => Response | Promise<Response>;
  refreshGate?: Promise<void>;
  exchangeCalls = 0;
  refreshCalls = 0;
  revokeCalls = 0;
  searchCalls = 0;
  appendCalls = 0;

  readonly fetch: FetchFn = (input, init) => this.handle(input, init);

  private async handle(input: string, init?: RequestInit): Promise<Response> {
    const url = new URL(input);
    const method = (init?.method ?? 'GET').toUpperCase();
    const headers = new Headers(init?.headers);
    const body = parseBody(init?.body);
    const call: NotionCall = { method, url, headers, body: isRecord(body) ? body : null };
    this.calls.push(call);
    const path = url.pathname;
    if (path === '/v1/oauth/token' && method === 'POST') {
      if (call.body?.grant_type === 'authorization_code') {
        this.exchangeCalls++;
        if (this.exchangeHandler) return this.exchangeHandler(call);
        return statusJson({ access_token: this.grant.access, refresh_token: this.grant.refresh, workspace_name: this.grant.workspace }, 200);
      }
      if (call.body?.grant_type === 'refresh_token') {
        this.refreshCalls++;
        if (this.refreshGate) await this.refreshGate;
        if (this.refreshHandler) return this.refreshHandler(call);
        if (call.body?.refresh_token !== this.validRefresh) return statusJson({ code: 'invalid_grant' }, 400);
        const next = { access: `access-nuevo-${this.refreshCalls}`, refresh: `refresh-nuevo-${this.refreshCalls}`, workspace: this.grant.workspace };
        this.grant = next;
        this.validAccess = next.access;
        this.validRefresh = next.refresh ?? '';
        return statusJson({ access_token: next.access, refresh_token: next.refresh, workspace_name: next.workspace }, 200);
      }
    }
    if (path === '/v1/oauth/revoke' && method === 'POST') {
      this.revokeCalls++;
      if (this.revokeHandler) return this.revokeHandler(call);
      return statusJson({}, 200);
    }
    const bearer = /^Bearer\s+(\S+)$/.exec(call.headers.get('authorization') ?? '')?.[1];
    if (path === '/v1/search' && method === 'POST') {
      this.searchCalls++;
      if (bearer !== this.validAccess) return statusJson({ code: 'unauthorized' }, 401);
      if (this.searchHandler) return this.searchHandler(call);
      return statusJson({ results: this.pages }, 200);
    }
    if (path.startsWith('/v1/blocks/') && path.endsWith('/children') && method === 'PATCH') {
      this.appendCalls++;
      if (bearer !== this.validAccess) return statusJson({ code: 'unauthorized' }, 401);
      if (this.appendHandler) return this.appendHandler(call);
      return statusJson({ object: 'list' }, 200);
    }
    return statusJson({ code: 'object_not_found' }, 404);
  }
}

const start = (notion: FakeNotion | undefined, opts: Partial<CloudOptions> = {}): Promise<CloudApp> =>
  startApp({
    mode: 'cloud',
    google: { clientId: 'google-id', clientSecret: 'google-secret' },
    ...(notion ? { notion: NOTION } : {}),
    fetch: (input, init) => (notion && input.startsWith('https://api.notion.com/') ? notion.fetch(input, init) : fakeGoogle(input, init)),
    ...opts,
  });

/** Opens the way to Notion and answers the `state` it goes with. */
async function askNotion(c: Client): Promise<string> {
  const res = await c.send('GET', '/api/cloud/connections/notion/connect');
  return new URL(res.headers.get('location') ?? '').searchParams.get('state') ?? '';
}

const comeBack = (c: Client, params: Record<string, string>): Promise<Response> =>
  c.send('GET', `/api/cloud/connections/notion/callback?${new URLSearchParams(params).toString()}`);

const connect = async (c: Client): Promise<number> => (await comeBack(c, { code: 'codigo-1', state: await askNotion(c) })).status;

async function ownerWithDoc(base: string): Promise<{ owner: Client; id: string }> {
  const owner = await googleUser(base, 'Ana');
  return { owner, id: (await createDoc(owner)).id };
}

/** Ana, connected, with a permission that Notion no longer takes. */
async function expiredAna(notion: FakeNotion): Promise<{ app: CloudApp; ana: Client }> {
  app = await start(notion);
  const ana = await googleUser(app.url, 'Ana');
  expect(await connect(ana)).toBe(200);
  notion.validAccess = 'vencido';
  return { app, ana };
}

/** The permission stored for the only connection, in clear. */
async function storedPermission(from: CloudApp): Promise<string | undefined> {
  const [row] = await from.db.select().from(connections);
  return row && new SecretBox(KEY).open(row.secret, `${row.userId}:notion`);
}

/** Connects again: Notion gives and takes this pair from now on. */
async function connectAgain(c: Client, notion: FakeNotion, access: string): Promise<void> {
  notion.grant = { access, refresh: `${access}-refresh`, workspace: 'Otro' };
  expect(await connect(c)).toBe(200);
  notion.validAccess = access;
  notion.validRefresh = `${access}-refresh`;
}

const targetsUrl = '/api/cloud/connections/notion/targets?q=%20pedidos%20';

describe('connections with Notion', () => {
  it('goes connect -> callback -> targets -> send with the exact embed block', async () => {
    const notion = new FakeNotion();
    app = await start(notion);
    const ana = await googleUser(app.url, 'Ana');
    const { id: docId } = await createDoc(ana);

    expect(await ana.json('GET', '/api/cloud/connections')).toEqual([{ provider: 'notion', connected: false, workspace: null }]);

    const begin = await ana.send('GET', '/api/cloud/connections/notion/connect');
    expect(begin.status).toBe(302);
    const location = new URL(begin.headers.get('location') ?? '');
    expect(`${location.origin}${location.pathname}`).toBe('https://api.notion.com/v1/oauth/authorize');
    expect(location.searchParams.get('client_id')).toBe(NOTION.clientId);
    expect(location.searchParams.get('redirect_uri')).toBe(`${app.url}/api/cloud/connections/notion/callback`);
    expect(location.searchParams.get('response_type')).toBe('code');
    expect(location.searchParams.get('owner')).toBe('user');
    const state = location.searchParams.get('state') ?? '';
    expect(state).not.toBe('');

    const cookies = setCookies(begin);
    const stateCookie = cookies.find((c) => c.startsWith('oak_connect_state=')) ?? '';
    expect(stateCookie).toMatch(/Max-Age=600/);
    expect(stateCookie).toMatch(/HttpOnly/i);
    expect(stateCookie).toMatch(/SameSite=Lax/i);
    const rawSession = /oak_session=([^;]+)/.exec(ana.cookie)?.[1] ?? '';
    const sessionKey = createHash('sha256').update(rawSession).digest('hex');
    const expectedCookie = createHash('sha256').update(`${sessionKey}:notion:${state}`).digest('hex');
    expect(stateCookie.split(';')[0]).toBe(`oak_connect_state=${expectedCookie}`);

    const callback = await comeBack(ana, { code: 'codigo-1', state });
    expect(callback.status).toBe(200);
    const html = await callback.text();
    expect(html).toContain(`<title>${cloudTexts().connections.doneTitle}</title>`);
    expect(html).toContain(`href="/"`);
    expect(callback.headers.get('referrer-policy')).toBe('no-referrer');
    expect(callback.headers.get('cache-control')).toBe('no-store');
    const csp = callback.headers.get('content-security-policy') ?? '';
    const script = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '';
    const hash = createHash('sha256').update(script).digest('base64');
    const style = /<style>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? '';
    const styleHash = createHash('sha256').update(style).digest('base64');
    expect(csp).toBe(`default-src 'none'; script-src 'sha256-${hash}'; style-src 'sha256-${styleHash}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`);
    expect(ana.cookie).not.toContain('oak_connect_state');

    const exchange = notion.calls.find((c) => c.url.pathname === '/v1/oauth/token' && c.body?.grant_type === 'authorization_code');
    expect(exchange?.method).toBe('POST');
    expect(exchange?.headers.get('authorization')).toBe(`Basic ${Buffer.from(`${NOTION.clientId}:${NOTION.clientSecret}`).toString('base64')}`);
    expect(exchange?.headers.get('notion-version')).toBe('2026-12-01');
    expect(exchange?.body).toEqual({ grant_type: 'authorization_code', code: 'codigo-1', redirect_uri: `${app.url}/api/cloud/connections/notion/callback` });

    const rows = await app.db.select().from(connections);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.workspace).toBe('Estudio');
    expect(rows[0]?.secret).not.toContain('access-1');
    expect(rows[0]?.secret).not.toContain('refresh-1');
    expect(rows[0]?.secret).not.toContain(NOTION.clientSecret);
    expect(rows[0]?.secret.startsWith('v1.')).toBe(true);

    expect(await ana.json('GET', '/api/cloud/connections')).toEqual([{ provider: 'notion', connected: true, workspace: 'Estudio' }]);

    const targets = await ana.json<SendTarget[]>('GET', targetsUrl);
    expect(targets).toEqual([
      { id: TARGET_ID, title: 'Pedidos', icon: '📦', url: 'https://www.notion.so/pedidos' },
      { id: OTHER_TARGET_ID, title: 'Sin título', icon: null, url: null },
      { id: '44444444-4444-4444-4444-444444444444', title: '', icon: null, url: null },
    ]);
    const search = notion.calls.find((c) => c.url.pathname === '/v1/search');
    expect(search?.method).toBe('POST');
    expect(search?.headers.get('authorization')).toBe('Bearer access-1');
    expect(search?.headers.get('notion-version')).toBe('2026-12-01');
    expect(search?.body).toEqual({
      query: 'pedidos',
      page_size: 50,
      filter: { property: 'object', value: 'page' },
      sort: { timestamp: 'last_edited_time', direction: 'descending' },
    });

    const noDashes = TARGET_ID.replaceAll('-', '');
    const link = ConnectorLinkSchema.parse(await ana.json<ConnectorLink>('POST', `/api/cloud/docs/${docId}/send`, { provider: 'notion', target: noDashes }));
    expect(link.url).toBe(`${app.url}/e/${link.token}`);
    expect(link.sites).toEqual(['notion']);

    const append = notion.calls.find((c) => c.url.pathname.endsWith('/children'));
    expect(append?.method).toBe('PATCH');
    expect(append?.url.href).toBe(`https://api.notion.com/v1/blocks/${noDashes}/children`);
    expect(append?.headers.get('authorization')).toBe('Bearer access-1');
    expect(append?.headers.get('notion-version')).toBe('2026-12-01');
    expect(append?.body).toEqual({ children: [{ type: 'embed', embed: { url: link.url } }] });

    const withDashes = await ana.json<ConnectorLink>('POST', `/api/cloud/docs/${docId}/send`, { provider: 'notion', target: TARGET_ID });
    expect(withDashes.token).toBe(link.token);
    expect(withDashes.sites).toEqual(['notion']);
    expect(notion.appendCalls).toBe(2);

    expect(await ana.status('POST', `/api/cloud/docs/${docId}/send`, { provider: 'notion', target: 'no-es-uuid' })).toBe(400);
  });

  it('answers the callback page in the language of the reader', async () => {
    const notion = new FakeNotion();
    app = await start(notion);
    const ana = await googleUser(app.url, 'Ana');
    const state = await askNotion(ana);
    const res = await fetch(`${app.url}/api/cloud/connections/notion/callback?code=codigo-1&state=${encodeURIComponent(state)}`, {
      headers: { cookie: `${ana.cookie}; oak-lang=en` },
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('<html lang="en">');
    expect(html).toContain('<title>Notion connected</title>');
    expect(html).toContain('Go to Oak');
  });

  it('rejects a callback from another session, another state or no session without storing or calling Notion', async () => {
    const notion = new FakeNotion();
    app = await start(notion);
    const ana = await googleUser(app.url, 'Ana');
    const beto = await googleUser(app.url, 'Beto');
    const anaState = await askNotion(ana);
    const betoState = await askNotion(beto);

    const otherSession = await comeBack(beto, { code: 'codigo-1', state: anaState });
    expect(otherSession.status).toBe(400);
    expect(await otherSession.text()).toContain(cloudTexts().connections.failedTitle);

    const otherState = await comeBack(ana, { code: 'codigo-1', state: betoState });
    expect(otherState.status).toBe(400);

    const withoutSession = await fetch(`${app.url}/api/cloud/connections/notion/callback?code=codigo-1&state=${encodeURIComponent(anaState)}`);
    expect(withoutSession.status).toBe(400);

    const foreignCancel = await comeBack(ana, { error: 'access_denied', state: betoState });
    expect(foreignCancel.status).toBe(400);
    expect((await comeBack(ana, { error: 'access_denied' })).status).toBe(400);

    expect(notion.exchangeCalls).toBe(0);
    expect(await app.db.select().from(connections)).toEqual([]);
  });

  it('takes each state once', async () => {
    const notion = new FakeNotion();
    app = await start(notion);
    const ana = await googleUser(app.url, 'Ana');
    const state = await askNotion(ana);
    expect((await comeBack(ana, { code: 'codigo-1', state })).status).toBe(200);
    expect((await comeBack(ana, { code: 'codigo-2', state })).status).toBe(400);
    expect(notion.exchangeCalls).toBe(1);
  });

  it('shows cancelled when Notion comes back with access_denied and stores nothing', async () => {
    const notion = new FakeNotion();
    app = await start(notion);
    const ana = await googleUser(app.url, 'Ana');
    const state = await askNotion(ana);
    const res = await comeBack(ana, { error: 'access_denied', state });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain(cloudTexts().connections.cancelledTitle);
    expect(notion.exchangeCalls).toBe(0);
    expect(ana.cookie).not.toContain('oak_connect_state');
    expect(await app.db.select().from(connections)).toEqual([]);

    const state2 = await askNotion(ana);
    const failed = await comeBack(ana, { error: 'server_error', state: state2 });
    expect(failed.status).toBe(400);
    expect(notion.exchangeCalls).toBe(0);
  });

  it('refreshes an expired permission once when two requests find it expired at the same time', async () => {
    const notion = new FakeNotion();
    app = await start(notion);
    const ana = await googleUser(app.url, 'Ana');
    expect(await connect(ana)).toBe(200);
    notion.validAccess = 'vencido';
    let release = (): void => undefined;
    notion.refreshGate = new Promise<void>((ok) => {
      release = ok;
    });

    const first = ana.json<SendTarget[]>('GET', targetsUrl);
    const second = ana.json<SendTarget[]>('GET', targetsUrl);
    await until(() => notion.refreshCalls === 1 && notion.searchCalls >= 2);
    await new Promise((ok) => setTimeout(ok, 30));
    release();
    const [a, b] = await Promise.all([first, second]);
    expect(a).toHaveLength(3);
    expect(b).toHaveLength(3);
    expect(notion.refreshCalls).toBe(1);
    expect(notion.searchCalls).toBe(4);

    const opened = await storedPermission(app);
    expect(opened).toContain('access-nuevo-1');
    expect(opened).toContain('refresh-nuevo-1');
  });

  it('deletes the row and answers 409 when the refresh is refused with invalid_grant', async () => {
    const notion = new FakeNotion();
    app = await start(notion);
    const ana = await googleUser(app.url, 'Ana');
    expect(await connect(ana)).toBe(200);
    notion.validAccess = 'vencido';
    notion.validRefresh = 'otro-refresh';

    const res = await ana.send('GET', targetsUrl);
    expect(res.status).toBe(CONNECTION_LOST);
    expect(await res.json()).toEqual({ error: cloudTexts().connections.lost });
    expect(notion.refreshCalls).toBe(1);
    expect(notion.searchCalls).toBe(1);
    expect(await app.db.select().from(connections)).toEqual([]);
  });

  it('deletes the row and answers 409 when there is no refresh token or the secret does not open', async () => {
    const notion = new FakeNotion();
    notion.grant = { access: 'access-sin-refresh', refresh: null, workspace: 'Estudio' };
    notion.validAccess = 'access-sin-refresh';
    notion.validRefresh = '';
    app = await start(notion);
    const ana = await googleUser(app.url, 'Ana');
    expect(await connect(ana)).toBe(200);
    notion.validAccess = 'vencido';
    const noRefresh = await ana.send('GET', targetsUrl);
    expect(noRefresh.status).toBe(CONNECTION_LOST);
    expect(await noRefresh.json()).toEqual({ error: cloudTexts().connections.lost });
    expect(notion.refreshCalls).toBe(0);
    expect(await app.db.select().from(connections)).toEqual([]);

    const state = await askNotion(ana);
    notion.grant = { access: 'access-bueno', refresh: 'refresh-bueno', workspace: 'Estudio' };
    notion.validAccess = 'access-bueno';
    notion.validRefresh = 'refresh-bueno';
    const done = await comeBack(ana, { code: 'codigo-2', state });
    expect(done.status).toBe(200);
    await app.db.update(connections).set({ secret: 'v1.basura.basura.basura' });
    const searchBefore = notion.searchCalls;
    const badSecret = await ana.send('GET', targetsUrl);
    expect(badSecret.status).toBe(CONNECTION_LOST);
    expect(await badSecret.json()).toEqual({ error: cloudTexts().connections.lost });
    expect(notion.searchCalls).toBe(searchBefore);
    expect(await app.db.select().from(connections)).toEqual([]);
  });

  it('takes invalid_grant in the OAuth shape too', async () => {
    const notion = new FakeNotion();
    const { app, ana } = await expiredAna(notion);
    notion.refreshHandler = () => statusJson({ error: 'invalid_grant', error_description: 'x' }, 400);
    expect(await ana.status('GET', targetsUrl)).toBe(CONNECTION_LOST);
    expect(await app.db.select().from(connections)).toEqual([]);
  });

  it('keeps the permission when Notion refuses the keys of the app at the refresh', async () => {
    const notion = new FakeNotion();
    const { app, ana } = await expiredAna(notion);
    notion.refreshHandler = () => statusJson({ code: 'unauthorized' }, 401);
    expect(await ana.status('GET', targetsUrl)).toBe(502);
    expect(await storedPermission(app)).toContain('refresh-1');
  });

  it('does not bring back a connection that was cut during its refresh, and revokes the new permission', async () => {
    const notion = new FakeNotion();
    const { app, ana } = await expiredAna(notion);
    let release = (): void => undefined;
    notion.refreshGate = new Promise<void>((ok) => {
      release = ok;
    });
    const waiting = ana.send('GET', targetsUrl);
    await until(() => notion.refreshCalls === 1);
    expect(await ana.status('DELETE', '/api/cloud/connections/notion')).toBe(204);
    release();
    expect((await waiting).status).toBe(CONNECTION_LOST);
    expect(await app.db.select().from(connections)).toEqual([]);
    expect(notion.calls.filter((c) => c.url.pathname === '/v1/oauth/revoke').map((c) => c.body)).toEqual([{ token: 'access-1' }, { token: 'access-nuevo-1' }]);
    expect(notion.searchCalls).toBe(1);
  });

  it.each([
    ['given', 200],
    ['refused', 400],
  ])('goes on with the new connection when the person connects again during a refresh that is %s', async (_name, status) => {
    const notion = new FakeNotion();
    const { app, ana } = await expiredAna(notion);
    notion.refreshHandler = async () => {
      await connectAgain(ana, notion, 'access-otra');
      return statusJson(status === 200 ? { access_token: 'access-tarde', refresh_token: 'refresh-tarde' } : { code: 'invalid_grant' }, status);
    };
    expect(await ana.json<SendTarget[]>('GET', targetsUrl)).toHaveLength(3);
    expect(await storedPermission(app)).toContain('access-otra-refresh');
    expect(notion.revokeCalls).toBe(0);
  });

  it('drops a permission refused right after its refresh, but not one connected in the meantime', async () => {
    const notion = new FakeNotion();
    const { app, ana } = await expiredAna(notion);
    notion.searchHandler = () => statusJson({ code: 'unauthorized' }, 401);
    expect(await ana.status('GET', targetsUrl)).toBe(CONNECTION_LOST);
    expect([notion.refreshCalls, notion.searchCalls]).toEqual([1, 2]);
    expect(await app.db.select().from(connections)).toEqual([]);

    await connectAgain(ana, notion, 'access-2');
    notion.validAccess = 'vencido';
    notion.searchHandler = async () => {
      await connectAgain(ana, notion, 'access-3');
      return statusJson({ code: 'unauthorized' }, 401);
    };
    expect(await ana.status('GET', targetsUrl)).toBe(CONNECTION_LOST);
    expect(await storedPermission(app)).toContain('access-3');
  });

  it('asks to connect again when the server stopped between the refresh and the store', async () => {
    const notion = new FakeNotion();
    const { app, ana } = await expiredAna(notion);
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    await app.db.execute(sql`ALTER TABLE connections ADD CONSTRAINT full_disk CHECK (length(secret) < 1) NOT VALID`);
    const [row] = await app.db.select().from(connections);
    expect(await ana.status('GET', targetsUrl)).toBe(500);
    expect(logged).toHaveBeenCalledOnce();
    expect(String(logged.mock.calls[0])).not.toMatch(/v1\.|access-|Estudio/);
    expect(await app.db.select().from(connections)).toEqual([row]);

    expect(await ana.status('GET', targetsUrl)).toBe(CONNECTION_LOST);
    expect(notion.refreshCalls).toBe(2);
    expect(await app.db.select().from(connections)).toEqual([]);
  });

  it('answers 409 and makes no public link when the sender is not connected', async () => {
    const notion = new FakeNotion();
    app = await start(notion);
    const { owner, id } = await ownerWithDoc(app.url);
    const res = await owner.send('POST', `/api/cloud/docs/${id}/send`, { provider: 'notion', target: TARGET_ID });
    expect(res.status).toBe(CONNECTION_LOST);
    expect(await res.json()).toEqual({ error: cloudTexts().connections.notConnected });
    expect(await owner.json('GET', `/api/cloud/docs/${id}/links`)).toEqual([]);
    expect(notion.calls).toEqual([]);
  });

  it('maps 429 with Retry-After to the wait message and header', async () => {
    const notion = new FakeNotion();
    app = await start(notion);
    const ana = await googleUser(app.url, 'Ana');
    expect(await connect(ana)).toBe(200);
    notion.searchHandler = () => statusJson({ code: 'rate_limited' }, 429, { 'retry-after': '9' });
    const res = await ana.send('GET', targetsUrl);
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('9');
    expect(await res.json()).toEqual({ error: cloudTexts().connections.busy(9) });
  });

  it('maps 404 and 403 to noPage and refused', async () => {
    const notion = new FakeNotion();
    app = await start(notion);
    const { owner, id } = await ownerWithDoc(app.url);
    expect(await connect(owner)).toBe(200);
    notion.searchHandler = () => statusJson({ code: 'object_not_found' }, 404);
    const missing = await owner.send('GET', targetsUrl);
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: cloudTexts().connections.noPage });

    notion.searchHandler = () => statusJson({ code: 'restricted_resource' }, 403);
    const refused = await owner.send('GET', targetsUrl);
    expect(refused.status).toBe(422);
    expect(await refused.json()).toEqual({ error: cloudTexts().connections.refused });

    notion.appendHandler = () => statusJson({ code: 'validation_error' }, 400);
    const send = await owner.send('POST', `/api/cloud/docs/${id}/send`, { provider: 'notion', target: TARGET_ID });
    expect(send.status).toBe(422);
    expect(await send.json()).toEqual({ error: cloudTexts().connections.refused });
  });

  it('answers 504 and appends only once when append times out or Notion answers 5xx', async () => {
    const notion = new FakeNotion();
    app = await start(notion);
    const { owner, id } = await ownerWithDoc(app.url);
    expect(await connect(owner)).toBe(200);

    notion.appendHandler = () => statusJson({ code: 'internal_error' }, 500);
    const fiveHundred = await owner.send('POST', `/api/cloud/docs/${id}/send`, { provider: 'notion', target: TARGET_ID });
    expect(fiveHundred.status).toBe(504);
    expect(await fiveHundred.json()).toEqual({ error: cloudTexts().connections.unsure });
    expect(notion.appendCalls).toBe(1);

    notion.appendHandler = () => Promise.reject(new DOMException('timeout', 'TimeoutError'));
    const timedOut = await owner.send('POST', `/api/cloud/docs/${id}/send`, { provider: 'notion', target: TARGET_ID });
    expect(timedOut.status).toBe(504);
    expect(await timedOut.json()).toEqual({ error: cloudTexts().connections.unsure });
    expect(notion.appendCalls).toBe(2);

    notion.appendHandler = () => Promise.reject(new TypeError('fetch failed'));
    expect(await owner.status('POST', `/api/cloud/docs/${id}/send`, { provider: 'notion', target: TARGET_ID })).toBe(504);
    expect(notion.appendCalls).toBe(3);
  });

  it('answers 502 when search is down and retries append once after an expired permission', async () => {
    const notion = new FakeNotion();
    app = await start(notion);
    const { owner, id } = await ownerWithDoc(app.url);
    expect(await connect(owner)).toBe(200);
    notion.searchHandler = () => statusJson({ code: 'service_unavailable' }, 503);
    const down = await owner.send('GET', targetsUrl);
    expect(down.status).toBe(502);
    expect(await down.json()).toEqual({ error: cloudTexts().connections.down });

    notion.searchHandler = undefined;
    let expiredOnce = true;
    notion.appendHandler = () => {
      if (expiredOnce) {
        expiredOnce = false;
        return statusJson({ code: 'unauthorized' }, 401);
      }
      return statusJson({ object: 'list' }, 200);
    };
    notion.refreshHandler = () => {
      notion.validAccess = 'access-tras-refresh';
      return statusJson({ access_token: 'access-tras-refresh', refresh_token: 'refresh-tras-refresh', workspace_name: 'Estudio' }, 200);
    };
    const res = await owner.send('POST', `/api/cloud/docs/${id}/send`, { provider: 'notion', target: TARGET_ID });
    expect(res.status).toBe(200);
    expect(notion.refreshCalls).toBe(1);
    expect(notion.appendCalls).toBe(2);
  });

  it('disconnects: deletes the row first, revokes, ignores the failure, and stays 204 without a row', async () => {
    const notion = new FakeNotion();
    app = await start(notion);
    const ana = await googleUser(app.url, 'Ana');
    expect(await connect(ana)).toBe(200);
    let rowsDuringRevoke = -1;
    notion.revokeHandler = async () => {
      rowsDuringRevoke = (await app?.db.select().from(connections))?.length ?? -2;
      return statusJson({ code: 'internal_error' }, 500);
    };
    expect(await ana.status('DELETE', '/api/cloud/connections/notion')).toBe(204);
    expect(rowsDuringRevoke).toBe(0);
    expect(await app.db.select().from(connections)).toEqual([]);
    expect(notion.revokeCalls).toBe(1);
    const revoke = notion.calls.find((c) => c.url.pathname === '/v1/oauth/revoke');
    expect(revoke?.body).toEqual({ token: 'access-1' });
    expect(revoke?.headers.get('notion-version')).toBe('2026-12-01');

    expect(await ana.status('DELETE', '/api/cloud/connections/notion')).toBe(204);
    expect(notion.revokeCalls).toBe(1);
  });

  it('refuses guests and local users with 403 needsAccount, and answers [] on the list', async () => {
    const notion = new FakeNotion();
    app = await start(notion);
    const visitor = await guest(app.url, 'Ana');
    expect(await visitor.json('GET', '/api/cloud/connections')).toEqual([]);
    const { id } = await createDoc(visitor);
    for (const [method, path, body] of [
      ['GET', '/api/cloud/connections/notion/connect', undefined],
      ['GET', targetsUrl, undefined],
      ['DELETE', '/api/cloud/connections/notion', undefined],
      ['POST', `/api/cloud/docs/${id}/send`, { provider: 'notion', target: TARGET_ID }],
    ] as const) {
      const res = await visitor.send(method, path, body);
      expect([method, path, res.status]).toEqual([method, path, 403]);
      expect(await res.json()).toEqual({ error: cloudTexts().connections.needsAccount });
    }
  });

  it('offers nothing in local mode, even with the keys', async () => {
    app = await start(new FakeNotion(), { mode: 'local' });
    const ana = new Client(app.url);
    await ana.json('POST', '/api/cloud/auth/local', { name: 'Ana' });
    expect(await ana.json('GET', '/api/cloud/connections')).toEqual([]);
    expect(await ana.status('GET', '/api/cloud/connections/notion/connect')).toBe(403);
    expect(await ana.status('GET', '/api/cloud/connections/notion/callback?code=x&state=y')).toBe(404);
  });

  it('refuses personal tokens and people who do not manage the document', async () => {
    const notion = new FakeNotion();
    app = await start(notion);
    const { owner, id } = await ownerWithDoc(app.url);
    const made = await owner.json<{ token: string }>('POST', '/api/cloud/tokens', { name: 'CLI' }, 201);
    for (const [method, path, body] of [
      ['GET', '/api/cloud/connections'],
      ['GET', '/api/cloud/connections/notion/connect'],
      ['GET', targetsUrl],
      ['DELETE', '/api/cloud/connections/notion'],
      ['POST', `/api/cloud/docs/${id}/send`, JSON.stringify({ provider: 'notion', target: TARGET_ID })],
    ] as const) {
      const res = await fetch(app.url + path, { method, body, headers: { authorization: `Bearer ${made.token}`, ...(body ? { 'content-type': 'application/json' } : {}) } });
      expect([method, path, res.status]).toEqual([method, path, 403]);
      expect(await res.json()).toEqual({ error: cloudTexts().auth.tokensFromPanel });
    }

    const beto = await googleUser(app.url, 'Beto');
    const link = await owner.json<{ token: string }>('POST', `/api/cloud/docs/${id}/links`, { role: 'edit' }, 201);
    await beto.json('POST', `/api/cloud/links/${link.token}/open`);
    const refused = await beto.send('POST', `/api/cloud/docs/${id}/send`, { provider: 'notion', target: TARGET_ID });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: cloudTexts().docs.managerOnly });
  });

  it('without keys lists nothing and answers 404 off on every provider route', async () => {
    app = await start(undefined);
    const ana = await googleUser(app.url, 'Ana');
    const { id } = await createDoc(ana);
    expect(await ana.json('GET', '/api/cloud/connections')).toEqual([]);
    for (const [method, path, body] of [
      ['GET', '/api/cloud/connections/notion/connect', undefined],
      ['GET', '/api/cloud/connections/notion/callback?code=x&state=y', undefined],
      ['GET', targetsUrl, undefined],
      ['DELETE', '/api/cloud/connections/notion', undefined],
      ['POST', `/api/cloud/docs/${id}/send`, { provider: 'notion', target: TARGET_ID }],
    ] as const) {
      const res = await ana.send(method, path, body);
      expect([method, path, res.status]).toEqual([method, path, 404]);
      expect(await res.json()).toEqual({ error: cloudTexts().connections.off });
    }
  });

  it('does not log tokens, codes, secrets or page titles', async () => {
    const notion = new FakeNotion();
    app = await start(notion, { logger: ['error', 'warn'] });
    const logs: string[] = [];
    const spies = (['warn', 'error', 'log'] as const).map((method) =>
      vi.spyOn(Logger.prototype, method).mockImplementation((...args: unknown[]) => {
        logs.push(args.map((arg) => (typeof arg === 'string' ? arg : String(arg))).join(' '));
      }),
    );
    try {
      const ana = await googleUser(app.url, 'Ana');
      const state = await askNotion(ana);
      notion.exchangeHandler = () => statusJson({ code: 'internal_error' }, 500);
      const failed = await comeBack(ana, { code: 'codigo-secreto', state });
      expect(failed.status).toBe(400);

      notion.exchangeHandler = undefined;
      expect(await connect(ana)).toBe(200);
      const targets = await ana.json<SendTarget[]>('GET', targetsUrl);
      expect(targets[0]?.title).toBe('Pedidos');
      notion.revokeHandler = () => statusJson({ code: 'internal_error' }, 500);
      expect(await ana.status('DELETE', '/api/cloud/connections/notion')).toBe(204);
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
    const all = logs.join('\n');
    expect(all).toContain('Notion respondió 500 internal_error');
    for (const forbidden of ['access-1', 'refresh-1', 'codigo-secreto', 'codigo-1', NOTION.clientSecret, NOTION.clientId, KEY.toString('base64'), 'Pedidos']) {
      expect(all).not.toContain(forbidden);
    }
  });

  it('deletes the connection row when the user is deleted', async () => {
    const notion = new FakeNotion();
    app = await start(notion);
    const ana = await googleUser(app.url, 'Ana');
    expect(await connect(ana)).toBe(200);
    const [user] = await app.db.select().from(users).where(eq(users.googleId, 'Ana'));
    expect(await app.db.select().from(connections)).toHaveLength(1);
    await app.db.delete(users).where(eq(users.id, user?.id ?? ''));
    expect(await app.db.select().from(connections)).toEqual([]);
  });

  it('limits targets, send and connect in the connections bucket', async () => {
    const notion = new FakeNotion();
    app = await start(notion, { limits: { connectionsPerMinute: 2 } });
    const ana = await googleUser(app.url, 'Ana');
    expect(await connect(ana)).toBe(200);
    expect(await ana.status('GET', targetsUrl)).toBe(200);
    const limited = await ana.send('GET', targetsUrl);
    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({ error: cloudTexts().http.tooManyRequests });
    expect(await ana.status('GET', '/api/cloud/connections/notion/connect')).toBe(429);
    const { id } = await createDoc(ana);
    expect(await ana.status('POST', `/api/cloud/docs/${id}/send`, { provider: 'notion', target: TARGET_ID })).toBe(429);
    expect(notion.appendCalls).toBe(0);
  });
});

describe('SecretBox', () => {
  const box = new SecretBox(Buffer.alloc(32, 3));
  const otherBox = new SecretBox(Buffer.alloc(32, 4));

  it('seals with v1, a new nonce each time and owner-bound AES-GCM', () => {
    const first = box.seal('access-token', 'u1:notion');
    const second = box.seal('access-token', 'u1:notion');
    expect(first.startsWith('v1.')).toBe(true);
    expect(second.startsWith('v1.')).toBe(true);
    expect(first).not.toBe(second);
    expect(first).not.toContain('access-token');
    expect(box.open(first, 'u1:notion')).toBe('access-token');
    expect(box.open(first, 'u2:notion')).toBeUndefined();
    expect(otherBox.open(first, 'u1:notion')).toBeUndefined();
    const parts = first.split('.');
    for (const at of [1, 2, 3]) {
      const changed = parts.map((part, k) => (k === at ? `${part.startsWith('A') ? 'B' : 'A'}${part.slice(1)}` : part)).join('.');
      expect(box.open(changed, 'u1:notion')).toBeUndefined();
    }
    const shortTag = [...parts.slice(0, 3), Buffer.from(parts[3] ?? '', 'base64url').subarray(0, 4).toString('base64url')].join('.');
    expect(box.open(shortTag, 'u1:notion')).toBeUndefined();
    expect(box.open('v2.abc.def.ghi', 'u1:notion')).toBeUndefined();
    expect(box.open('no-es-un-sello', 'u1:notion')).toBeUndefined();
  });
});
