import WebSocket from 'ws';
import type { JsonObject } from '../../src/sync/index.js';
import { createCloudApp, type CloudApp } from '../src/app.js';
import type { CloudOptions, FetchFn } from '../src/config.js';
import type { CreatedInvite, TeamSummary } from '../src/teams/teams.service.js';

/** A server on a free port with an in-memory database; rooms unload as soon as they empty unless roomGraceMs says otherwise. */
export function startApp(opts: Partial<CloudOptions> = {}): Promise<CloudApp> {
  return createCloudApp({ mode: 'local', port: 0, host: '127.0.0.1', dataDir: null, logger: false, roomGraceMs: 0, packagesDir: null, ...opts });
}

export async function until(check: () => boolean | Promise<boolean>, ms = 5000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) throw new Error('Se agotó la espera.');
    await new Promise((ok) => setTimeout(ok, 20));
  }
}

export const FLOW: JsonObject = {
  type: 'flow',
  title: 'Pedido',
  nodes: [
    { id: 'a', label: 'Recibir' },
    { id: 'b', label: 'Procesar' },
    { id: 'c', label: 'Entregar' },
  ],
  edges: [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c' },
  ],
};

/** Every Set-Cookie header of a response (Headers.getSetCookie, typed here for older lib.dom versions). */
export const setCookies = (res: Response): string[] => (res.headers as Headers & { getSetCookie(): string[] }).getSetCookie();

export const jsonResponse = (body: unknown): Response => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });

/** fetch with a cookie jar, like one browser. */
export class Client {
  private readonly cookies = new Map<string, string>();

  constructor(readonly base: string) {}

  /** The same browser pointed at another server (a restarted one). */
  at(base: string): Client {
    const next = new Client(base);
    for (const [k, v] of this.cookies) next.cookies.set(k, v);
    return next;
  }

  get cookie(): string {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  async send(method: string, path: string, body?: unknown, extra: Record<string, string> = {}): Promise<Response> {
    const headers: Record<string, string> = { ...extra };
    if (this.cookies.size > 0) headers.cookie = this.cookie;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(this.base + path, { method, headers, redirect: 'manual', ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    for (const line of setCookies(res)) {
      const [pair = '', ...attrs] = line.split(';');
      const eq = pair.indexOf('=');
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      const expired = attrs.some((a: string) => /^\s*expires=/i.test(a) && new Date(a.split('=')[1] ?? '').getTime() < Date.now());
      if (!value || expired) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return res;
  }

  /** Sends and returns the JSON body, failing unless the status is `status`. */
  async json<T>(method: string, path: string, body?: unknown, status = 200): Promise<T> {
    const res = await this.send(method, path, body);
    const text = await res.text();
    if (res.status !== status) throw new Error(`${method} ${path} → ${res.status} (esperaba ${status}): ${text}`);
    return (text ? JSON.parse(text) : undefined) as T;
  }

  status(method: string, path: string, body?: unknown): Promise<number> {
    return this.send(method, path, body).then(async (res) => {
      await res.arrayBuffer();
      return res.status;
    });
  }
}

export async function guest(base: string, name: string): Promise<Client> {
  const c = new Client(base);
  await c.json('POST', '/api/cloud/auth/guest', { name });
  return c;
}

export const createDoc = (c: Client, teamId?: string): Promise<{ id: string }> =>
  c.json<{ id: string }>('POST', '/api/cloud/docs', { title: 'Pedido', format: 'json', content: FLOW, ...(teamId ? { teamId } : {}) }, 201);

export const createTeam = (c: Client, name = 'Acme'): Promise<TeamSummary> => c.json<TeamSummary>('POST', '/api/cloud/teams', { name }, 201);
export const invite = (c: Client, teamId: string, body: object = {}): Promise<CreatedInvite> => c.json<CreatedInvite>('POST', `/api/cloud/teams/${teamId}/invites`, body, 201);
export const tokenOf = (created: CreatedInvite): string => created.url.split('/#/t/')[1] ?? '';
export const join = (c: Client, created: CreatedInvite): Promise<TeamSummary> => c.json<TeamSummary>('POST', `/api/cloud/invites/${tokenOf(created)}/join`);

/** Google stand-in for any number of accounts: the authorization code is the account (`sub`, also its name). */
export const fakeGoogle: FetchFn = async (url, init) => {
  if (url.startsWith('https://oauth2.googleapis.com/token')) {
    const code = new URLSearchParams(String(init?.body ?? '')).get('code') ?? '';
    return code === 'rechazado' ? new Response('no', { status: 400 }) : jsonResponse({ access_token: code });
  }
  const sub = /Bearer (\S+)/.exec(new Headers(init?.headers).get('authorization') ?? '')?.[1] ?? '';
  return jsonResponse({ sub, name: sub });
};

/** Goes through the Google login of a server started with `fakeGoogle`; answers the callback's response. */
export async function signInWithGoogle(c: Client, account: string): Promise<Response> {
  const start = await c.send('GET', '/api/cloud/auth/google');
  const state = new URL(start.headers.get('location') ?? '').searchParams.get('state') ?? '';
  return c.send('GET', `/api/cloud/auth/google/callback?code=${account}&state=${state}`);
}

/** A browser signed in with Google as `account`. */
export async function googleUser(base: string, account: string): Promise<Client> {
  const c = new Client(base);
  const res = await signInWithGoogle(c, account);
  if (res.status !== 302) throw new Error(`No se pudo entrar con Google como ${account}: ${res.status}`);
  return c;
}

/** Joins the document's room with `headers`; resolves with the open socket, or "<status>" when the upgrade is refused. */
export function joinRoom(base: string, docId: string, headers: Record<string, string>): Promise<WebSocket | string> {
  return new Promise((ok) => {
    const ws = new WebSocket(`${base.replace(/^http/, 'ws')}/sync/${docId}`, { headers });
    ws.on('unexpected-response', (_req, res) => ok(String(res.statusCode)));
    ws.on('error', () => undefined);
    ws.on('open', () => ok(ws));
  });
}

/** The close code of the socket, once it closes (-1 when it already had). */
export const closeCode = (ws: WebSocket): Promise<number> =>
  new Promise((ok) => {
    if (ws.readyState === ws.CLOSED) return ok(-1);
    ws.on('close', (code) => ok(code));
  });
