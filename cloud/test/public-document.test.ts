import { createServer, request, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readPublicDocument, type DocumentDeps } from '../src/oauth/public-document.js';
import { isOwnRedirect, isRedirect } from '../src/oauth/redirects.js';

const URL_OF_APP = 'https://apps.example/oauth/client.json';
const servers: Server[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.closeAllConnections(), server.close();
});

/** A server in the place of the one that the address names. */
async function answering(listener: RequestListener): Promise<DocumentDeps> {
  const server = createServer(listener);
  servers.push(server);
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const { port } = server.address() as AddressInfo;
  return { resolve: async () => ['93.184.216.34'], open: ({ servername: _name, ...options }, onAnswer) => request({ ...options, host: '127.0.0.1', port }, onAnswer) };
}
const never = vi.fn(() => {
  throw new Error('No debía conectarse.');
});

describe('the document of an app', () => {
  it('is read from the address that was checked, with its own name', async () => {
    let host: string | undefined;
    const deps = await answering((req, res) => {
      host = req.headers.host;
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=600' }).end('{"a":1}');
    });
    const open = vi.fn(deps.open);
    expect(await readPublicDocument(URL_OF_APP, { ...deps, open })).toEqual({ text: '{"a":1}', maxAgeMs: 600_000 });
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ host: '93.184.216.34', servername: 'apps.example', port: 443, agent: false }), expect.any(Function));
    expect(host).toBe('apps.example');
  });

  it.each([
    'http://apps.example/c.json',
    'https://127.0.0.1/c.json',
    'https://[::1]/c.json',
    'https://2130706433/c.json',
    'https://localhost/c.json',
    'https://apps.example:8443/c.json',
    'https://user:pass@apps.example/c.json',
    'file:///etc/passwd',
  ])('is not read from %s', async (url) => {
    await expect(readPublicDocument(url, { resolve: async () => ['93.184.216.34'], open: never })).rejects.toThrow('no es pública');
  });

  it.each([['127.0.0.1'], ['10.0.0.5'], ['172.17.0.1'], ['192.168.1.1'], ['169.254.169.254'], ['100.64.0.1'], ['0.0.0.0'], ['224.0.0.1'], ['::1'], ['fd00::1'], ['fe80::1'], ['::ffff:10.0.0.1'], ['::ffff:7f00:1'], ['64:ff9b::a9fe:a9fe'], ['2002:7f00:1::']])(
    'is not read when the name leads to %s, not even among good ones',
    async (address) => {
      await expect(readPublicDocument(URL_OF_APP, { resolve: async () => ['93.184.216.34', address], open: never })).rejects.toThrow('no es pública');
    },
  );

  it('is not read when the name leads nowhere', async () => {
    await expect(readPublicDocument(URL_OF_APP, { resolve: async () => [], open: never })).rejects.toThrow('no es pública');
  });

  it.each<[string, RequestListener]>([
    ['a redirect', (_req, res) => void res.writeHead(302, { location: 'http://169.254.169.254/' }).end()],
    ['a page', (_req, res) => void res.writeHead(200, { 'content-type': 'text/html' }).end('<html>')],
    ['an error', (_req, res) => void res.writeHead(500, { 'content-type': 'application/json' }).end('{}')],
  ])('is not %s', async (_name, listener) => {
    await expect(readPublicDocument(URL_OF_APP, await answering(listener))).rejects.toThrow('no dio un documento');
  });

  it('is small and quick', async () => {
    const big = await answering((_req, res) => void res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify('a'.repeat(5000))));
    await expect(readPublicDocument(URL_OF_APP, { ...big, maxBytes: 1000 })).rejects.toThrow('demasiado grande');
    const slow = await answering((_req, res) => void res.writeHead(200, { 'content-type': 'application/json' }).write('{'));
    await expect(readPublicDocument(URL_OF_APP, { ...slow, timeoutMs: 150 })).rejects.toThrow();
    await expect(readPublicDocument(URL_OF_APP, { resolve: () => new Promise(() => undefined), open: never, timeoutMs: 50 })).rejects.toThrow('tardó');
  });
});

describe('the way back to an app', () => {
  it.each([
    ['https://claude.ai/api/mcp/auth_callback', true],
    ['http://localhost/callback', true],
    ['http://127.0.0.1:9/cb', true],
    ['http://[::1]:9/cb', true],
    ['http://claude.ai/cb', false],
    ['https://a.example/#x', false],
    ['https://u:p@a.example/', false],
    ['javascript:alert(1)', false],
    ['cursor://x/cb', false],
    ['nada', false],
  ])('%s: %s', (uri, isGood) => expect(isRedirect(uri)).toBe(isGood));

  it.each([
    ['http://localhost:51000/callback', true],
    ['http://localhost/callback', true],
    ['http://127.0.0.1:51000/callback', false],
    ['http://localhost:51000/callback/', false],
    ['http://localhost:51000/other', false],
    ['http://localhost:99999/callback', false],
    ['https://localhost:51000/callback', false],
    ['http://localhost.evil.example/callback', false],
    ['https://a.example/cb', true],
    ['https://a.example:444/cb', false],
  ])('%s is of the app: %s', (uri, isOwn) => expect(isOwnRedirect(uri, ['http://localhost/callback', 'https://a.example/cb'])).toBe(isOwn));
});
