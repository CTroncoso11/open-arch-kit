import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { CloudApp } from '../src/app.js';
import { LOST_ANSWER_MS } from '../src/oauth/grants.service.js';
import { App, call, connectApp, openMcp } from './app-client.js';
import { guest, startApp, until, type Client } from './helpers.js';

let server: CloudApp;
beforeAll(async () => {
  server = await startApp({ mode: 'cloud', limits: { docsPerMinute: 1000 } });
});
afterAll(() => server.close());

const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
const flowOf = (count: number): object => {
  const nodes = Array.from({ length: count }, (_, i) => ({ id: `n${i}`, label: `Paso ${i}` }));
  return { type: 'flow', nodes, edges: nodes.slice(1).map(({ id }, i) => ({ from: `n${i}`, to: id })) };
};
const post = (path: string, fields: Record<string, string>): Promise<Response> => fetch(server.url + path, { method: 'POST', body: new URLSearchParams(fields) });
const tokensOf = (app: App): { client_id: string; refresh_token: string } => ({ client_id: app.information?.client_id ?? '', refresh_token: app.saved?.refresh_token ?? '' });

const WAYS: [string, (person: Client, app: App) => Promise<unknown>][] = [
  [
    'the person removes it',
    async (person) => {
      const [row] = await person.json<{ id: string }[]>('GET', '/api/cloud/tokens');
      await person.json('DELETE', `/api/cloud/tokens/${row?.id}`, undefined, 204);
    },
  ],
  [
    'it gives its token back',
    async (_person, app) => {
      const { client_id, refresh_token } = tokensOf(app);
      expect((await post('/oauth/revoke', { client_id, token: refresh_token })).status).toBe(200);
    },
  ],
  [
    'there is a copy of its token',
    async (_person, app) => {
      const sent = { grant_type: 'refresh_token', ...tokensOf(app) };
      const changed = await post('/oauth/token', sent);
      expect(changed.status).toBe(200);
      const { access_token } = (await changed.json()) as { access_token: string };
      const used = await fetch(`${server.url}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${access_token}`, 'content-type': 'application/json' }, body: '{}' });
      expect(used.status).not.toBe(401);
      await server.db.execute(sql`update oauth_tokens set used_at = used_at - make_interval(secs => ${LOST_ANSWER_MS / 1000 + 1})`);
      expect((await post('/oauth/token', sent)).status).toBe(400);
    },
  ],
  [
    'its account is deleted',
    async () => {
      await server.db.execute(sql`delete from sessions`);
      await server.db.execute(sql`delete from documents`);
      await server.cleanup.run();
    },
  ],
];

it.each(WAYS)('an app writes nothing after %s, not even what it had asked before', async (_way, putOut) => {
  const person = await guest(server.url, 'Ana');
  const app = await connectApp(person, new App());
  const client = await openMcp(server.url, app);
  const made = Array.from({ length: 7 }, (_, i) => call(client, 'cloud_create_doc', { title: `D${i}`, spec: flowOf(400) }));
  const answers = Promise.all(made.map((answer) => answer.then(({ isError }) => isError !== true, () => false)));
  const rows = async (): Promise<unknown[]> => ((await server.db.execute(sql`select id from documents`)) as { rows: unknown[] }).rows;
  const already = (await rows()).length;
  await until(async () => (await rows()).length > already, 20_000);
  await putOut(person, app);
  const before = await rows();
  expect((await answers).filter(Boolean).length).toBeLessThan(made.length - 1);
  await wait(2500);
  expect(await rows()).toEqual(before);
  await client.close();
}, 60_000);
