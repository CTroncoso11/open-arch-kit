import { IncomingMessage } from 'node:http';
import { Socket } from 'node:net';
import { describe, expect, it } from 'vitest';
import { LAN_COOKIE, LAN_PARAM, hostAllowed, localGuard, originAllowed } from './http-guard.js';

function request(method: string, headers: Record<string, string>, remoteAddress = '127.0.0.1'): IncomingMessage {
  const socket = new Socket();
  Object.defineProperty(socket, 'remoteAddress', { value: remoteAddress });
  const req = new IncomingMessage(socket);
  req.method = method;
  req.headers = { host: '127.0.0.1:4981', ...headers };
  return req;
}

const at = (path: string): URL => new URL(path, 'http://localhost');

describe('hostAllowed', () => {
  it('accepts loopback names and IP literals, refuses other names (DNS rebinding)', () => {
    for (const host of ['localhost:1', '127.0.0.1:1', '[::1]:1', 'app.localhost', '192.168.1.20:4800']) expect(hostAllowed(host)).toBe(true);
    for (const host of [undefined, '', 'attacker.example:4981', 'evil.com']) expect(hostAllowed(host)).toBe(false);
  });
});

describe('originAllowed', () => {
  it('accepts no Origin or the same host only', () => {
    expect(originAllowed(undefined, '127.0.0.1:1')).toBe(true);
    expect(originAllowed('http://127.0.0.1:1', '127.0.0.1:1')).toBe(true);
    expect(originAllowed('http://localhost:4980', '127.0.0.1:4981')).toBe(false);
    expect(originAllowed('null', '127.0.0.1:1')).toBe(false);
  });
});

describe('localGuard', () => {
  const guard = localGuard(false);
  const json = { 'content-type': 'application/json' };

  it('refuses a foreign Host with 421', () => {
    expect(guard.check(request('GET', { host: 'attacker.example:4981' }), at('/api/files'), true)?.status).toBe(421);
  });

  it('refuses cross-site changes: other Origin (403) or a simple-request body (415)', () => {
    expect(guard.check(request('POST', { ...json, origin: 'https://evil.example' }), at('/api/new'), true)?.status).toBe(403);
    expect(guard.check(request('POST', { 'content-type': 'text/plain' }), at('/api/new'), true)?.status).toBe(415);
    expect(guard.check(request('POST', {}), at('/api/new'), true)?.status).toBe(415);
    expect(guard.check(request('POST', { ...json, origin: 'http://127.0.0.1:4981' }), at('/api/new'), true)).toBeUndefined();
    expect(guard.check(request('PUT', { 'content-type': 'application/json; charset=utf-8' }), at('/api/source'), true)).toBeUndefined();
    expect(guard.check(request('GET', { origin: 'https://evil.example' }), at('/api/files'), true)).toBeUndefined();
  });

  it('on the network asks other machines for the run key, set once as a cookie by the printed link', () => {
    const lan = localGuard(true);
    const key = lan.lanKey ?? '';
    expect(key.length).toBeGreaterThan(16);
    const remote = '192.168.1.132';
    expect(lan.check(request('GET', {}), at('/api/source?file=a.json'), true)).toBeUndefined();
    expect(lan.check(request('GET', {}, remote), at('/api/source?file=a.json'), true)?.status).toBe(401);
    expect(lan.check(request('GET', {}, remote), at(`/?${LAN_PARAM}=wrong`), true)?.status).toBe(401);
    const entry = lan.check(request('GET', {}, remote), at(`/?${LAN_PARAM}=${key}`), true);
    expect(entry).toMatchObject({ status: 302, headers: { location: '/' } });
    expect(entry?.headers?.['set-cookie']).toContain(`${LAN_COOKIE}=${key}`);
    expect(lan.check(request('GET', { cookie: `${LAN_COOKIE}=${key}` }, remote), at('/api/files'), true)).toBeUndefined();
    expect(lan.check(request('PUT', { cookie: `${LAN_COOKIE}=${key}`, ...json }, remote), at('/api/source'), true)).toBeUndefined();
    expect(lan.check(request('PUT', { cookie: `${LAN_COOKIE}=nope`, ...json }, remote), at('/api/source'), true)?.status).toBe(401);
  });
});

describe('tooManyValues', () => {
  it('counts every JSON value and stops past the limit', async () => {
    const { tooManyValues, MAX_BODY_VALUES } = await import('./live-http.js');
    expect(tooManyValues({ a: [1, 2, { b: 'c' }] }, 6)).toBe(false);
    expect(tooManyValues({ a: [1, 2, { b: 'c' }] }, 5)).toBe(true);
    expect(tooManyValues({ ids: Array<number>(2_500_000).fill(1) })).toBe(true);
    expect(tooManyValues({ nodes: Array.from({ length: 2000 }, (_v, i) => ({ id: `n${i}`, label: 'x' })) })).toBe(false);
    expect(MAX_BODY_VALUES).toBeGreaterThan(10_000);
  });
});
