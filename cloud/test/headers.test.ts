import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { CloudApp } from '../src/app.js';
import { startApp } from './helpers.js';

let app: CloudApp;
let webDir = '';
beforeEach(async () => {
  webDir = await mkdtemp(join(tmpdir(), 'oak-headers-'));
  await writeFile(join(webDir, 'index.html'), '<!doctype html><title>Panel</title>');
  await writeFile(join(webDir, 'view.html'), '<!doctype html><!--oak:meta-->');
  app = await startApp({ mode: 'cloud', webDir });
});
afterEach(async () => {
  await app.close();
  await rm(webDir, { recursive: true, force: true });
});

const headersOf = async (path: string): Promise<(string | null)[]> => {
  const { headers } = await fetch(app.url + path);
  return [headers.get('x-content-type-options'), headers.get('referrer-policy')];
};

it('no page tells another site its address, and no file passes for another type', async () => {
  for (const path of ['/', '/some/route', '/api/cloud/config', '/api/nothing']) expect(await headersOf(path), path).toEqual(['nosniff', 'same-origin']);
});

it('the page inside other sites keeps its own rule', async () => {
  expect(await headersOf('/e/nothing')).toEqual(['nosniff', 'no-referrer']);
});

it('a target that is not an address is not an error of the server', async () => {
  const { port } = app;
  const answer = await new Promise<string>((ok, reject) => {
    let text = '';
    const socket = connect(port, '127.0.0.1', () => socket.write('GET //[ HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n'));
    socket.on('data', (piece: Buffer) => (text += piece.toString()));
    socket.on('end', () => ok(text));
    socket.on('error', reject);
  });
  expect(answer).toMatch(/^HTTP\/1\.1 200 /);
});
