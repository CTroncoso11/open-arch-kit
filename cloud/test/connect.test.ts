import { afterEach, describe, expect, it } from 'vitest';
import type { ConnectClaim, ConnectStarted } from '../../src/connect/contract.js';
import type { CloudApp } from '../src/app.js';
import { CONNECT_MS, ConnectService } from '../src/auth/connect.service.js';
import type { Me } from '../src/auth/sessions.service.js';
import { TokensService, type CreatedToken, type TokenSummary } from '../src/auth/tokens.service.js';
import { Client, guest, startApp } from './helpers.js';

let app: CloudApp | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

const BASE = '/api/cloud/connect';
const REQUEST = { agents: ['claude', 'codex'], computer: 'MY-PC' };
const start = (terminal: Client): Promise<ConnectStarted> => terminal.json<ConnectStarted>('POST', BASE, REQUEST, 201);
const claim = (terminal: Client, device: string): Promise<ConnectClaim> => terminal.json<ConnectClaim>('POST', `${BASE}/claim`, { device });

describe('connecting the agents of a computer', () => {
  it('gives one token per agent, once, to the terminal that asked and only after the approval', async () => {
    app = await startApp({ mode: 'cloud' });
    const terminal = new Client(app.url);
    const ana = await guest(app.url, 'Ana');
    const { device, code } = await start(terminal);
    expect(await claim(terminal, device)).toEqual({ state: 'waiting' });
    expect(await ana.json('GET', `${BASE}/${code}`)).toEqual(REQUEST);
    expect(await ana.status('POST', `${BASE}/${code}/approve`)).toBe(204);
    expect(await terminal.status('POST', `${BASE}/claim`, { device: code })).toBe(404);

    const claimed = await claim(terminal, device);
    if (claimed.state !== 'approved') throw new Error('not approved');
    expect(Object.keys(claimed.tokens)).toEqual(['claude', 'codex']);
    const me = await fetch(`${app.url}/api/cloud/me`, { headers: { authorization: `Bearer ${claimed.tokens.claude}` } });
    expect(((await me.json()) as Me).name).toBe('Ana');
    const listed = await ana.json<TokenSummary[]>('GET', '/api/cloud/tokens');
    expect(listed.map(({ name, lastUsedAt }) => [name, lastUsedAt !== null]).sort()).toEqual([['Claude Code · MY-PC', true], ['Codex · MY-PC', false]]);
    expect(await terminal.status('POST', `${BASE}/claim`, { device })).toBe(404);
  });

  it('gives the tokens to only one of two claims at once', async () => {
    app = await startApp({ mode: 'cloud' });
    const terminal = new Client(app.url);
    const ana = await guest(app.url, 'Ana');
    const { device, code } = await start(terminal);
    await ana.status('POST', `${BASE}/${code}/approve`);
    const both = await Promise.all([1, 2].map(() => terminal.status('POST', `${BASE}/claim`, { device })));
    expect(both.sort()).toEqual([200, 404]);
    expect(await ana.json<TokenSummary[]>('GET', '/api/cloud/tokens')).toHaveLength(2);
  });

  it('needs a session of the browser, not a token, and the origin of the editor', async () => {
    app = await startApp({ mode: 'cloud' });
    const { code } = await start(new Client(app.url));
    expect(await new Client(app.url).status('POST', `${BASE}/${code}/approve`)).toBe(401);
    const ana = await guest(app.url, 'Ana');
    const { token } = await ana.json<CreatedToken>('POST', '/api/cloud/tokens', { name: 't' }, 201);
    const approve = (headers: Record<string, string>): Promise<number> => fetch(`${app?.url}${BASE}/${code}/approve`, { method: 'POST', headers }).then((res) => res.status);
    expect(await approve({ authorization: `Bearer ${token}` })).toBe(403);
    expect(await approve({ cookie: ana.cookie, origin: 'https://evil.example' })).toBe(403);
  });

  it('cannot be approved again by another account, and a cancelled one is gone', async () => {
    app = await startApp({ mode: 'cloud' });
    const terminal = new Client(app.url);
    const [ana, eve] = [await guest(app.url, 'Ana'), await guest(app.url, 'Eve')];
    const first = await start(terminal);
    await ana.status('POST', `${BASE}/${first.code}/approve`);
    expect(await eve.status('POST', `${BASE}/${first.code}/approve`)).toBe(404);
    const second = await start(terminal);
    expect(await ana.status('DELETE', `${BASE}/${second.code}`)).toBe(204);
    expect(await terminal.status('POST', `${BASE}/claim`, { device: second.device })).toBe(404);
  });

  it('is never shown inside the page of another site', async () => {
    app = await startApp({ mode: 'cloud' });
    const res = await fetch(`${app.url}/`);
    expect(res.headers.get('content-security-policy')).toBe("frame-ancestors 'self'");
  });

  it('refuses wrong requests and too many in a minute', async () => {
    app = await startApp({ mode: 'cloud', limits: { connectsPerMinute: 2 } });
    const terminal = new Client(app.url);
    expect(await terminal.status('POST', BASE, { agents: ['virus'], computer: '' })).toBe(400);
    await start(terminal);
    expect(await terminal.status('POST', BASE, REQUEST)).toBe(429);
  });

  it('forgets a request when its time is over', async () => {
    app = await startApp({ mode: 'cloud' });
    const service = new ConnectService(new TokensService(app.db));
    const { code, device } = service.start({ agents: ['claude'], computer: '' }, 0);
    expect(service.find(code.toLowerCase(), CONNECT_MS - 1).agents).toEqual(['claude']);
    expect(() => service.find(code, CONNECT_MS)).toThrow();
    expect(() => service.approve(code, 'u', CONNECT_MS)).toThrow();
    await expect(service.claim(device, CONNECT_MS)).rejects.toThrow();
  });
});
