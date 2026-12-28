import { afterEach, describe, expect, it } from 'vitest';
import type { CloudApp } from '../src/app.js';
import { startApp } from './helpers.js';

let app: CloudApp | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

const ask = async (path: string, cookie: string, init: RequestInit = {}): Promise<[number, unknown]> => {
  const res = await fetch(`${app?.url}${path}`, { ...init, headers: { ...init.headers, cookie } });
  return [res.status, await res.json()];
};

const post = (type: string, body: string): RequestInit => ({ method: 'POST', headers: { 'content-type': type }, body });

describe('the language of the answers', () => {
  it.each([
    ['en', 'oak-lang=en', ['Route not found.', 'Enter a name.', 'The body is not valid JSON.', 'The body must be JSON.']],
    ['es', '', ['Ruta no encontrada.', 'Escribe un nombre.', 'El cuerpo no es JSON válido.', 'El cuerpo debe ser JSON.']],
  ])('answers in %s', async (_lang, cookie, [noRoute, noName, badJson, notJson]) => {
    app = await startApp();
    expect(await ask('/api/cloud/nothing', cookie)).toEqual([404, { error: noRoute }]);
    expect(await ask('/api/cloud/auth/local', cookie, post('application/json', '{"name":""}'))).toEqual([400, { error: `name: ${noName}` }]);
    expect(await ask('/api/cloud/auth/local', cookie, post('application/json', '{'))).toEqual([400, { error: badJson }]);
    expect(await ask('/api/cloud/auth/local', cookie, post('text/plain', 'Ana'))).toEqual([415, { error: notJson }]);
  });
});
