/**
 * Smoke test of a running server (local or cloud): a document, two live editors, its text to download and, with
 * --restart, that the document survives a restart of the server.
 *
 *   node --import tsx scripts/deploy-check.ts --url https://diagramas.example.com
 *   node --import tsx scripts/deploy-check.ts --url http://127.0.0.1:4900 --restart "docker compose -f docker-compose.yml restart app"
 *
 * Leaves one document named "Prueba de despliegue" (a guest's in the cloud: it expires in 7 days).
 */
import { execSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { connectDoc, type DocConnection } from '../../src/cloud-client.js';

const { values } = parseArgs({ options: { url: { type: 'string' }, restart: { type: 'string' } } });
const base = (values.url ?? 'http://127.0.0.1:4900').replace(/\/+$/, '');

const FLOW = {
  type: 'flow',
  title: 'Prueba de despliegue',
  nodes: [
    { id: 'a', label: 'Recibir' },
    { id: 'b', label: 'Entregar' },
  ],
  edges: [{ from: 'a', to: 'b' }],
};

const ok = (what: string): void => console.log(`ok   ${what}`);

async function until(test: () => boolean | Promise<boolean>, what: string, ms = 15_000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await test())) {
    if (Date.now() > end) throw new Error(`Se agotó la espera: ${what}.`);
    await new Promise((done) => setTimeout(done, 200));
  }
}

async function send(method: string, path: string, cookie: string, body?: object): Promise<Response> {
  const headers: Record<string, string> = { origin: base };
  if (cookie) headers.cookie = cookie;
  if (body) headers['content-type'] = 'application/json';
  return fetch(base + path, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
}

async function json<T>(method: string, path: string, cookie: string, body?: object): Promise<T> {
  const res = await send(method, path, cookie, body);
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${text}`);
  return JSON.parse(text) as T;
}

async function login(): Promise<string> {
  const { mode } = await json<{ mode: 'local' | 'cloud' }>('GET', '/api/cloud/config', '');
  const res = await send('POST', mode === 'cloud' ? '/api/cloud/auth/guest' : '/api/cloud/auth/local', '', { name: 'Prueba de despliegue' });
  if (!res.ok) throw new Error(`No se pudo entrar (${res.status}): ${await res.text()}`);
  const cookie = res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0] ?? '')
    .find((c) => c.startsWith('oak_session='));
  if (!cookie) throw new Error('El servidor no devolvió la cookie de sesión.');
  ok(`sesión ${mode === 'cloud' ? 'de invitado' : 'local'}`);
  return cookie;
}

const titles = (c: DocConnection): string => `${String(c.doc.getMap('doc').get('title'))} / ${String(c.doc.getMap('meta').get('title'))}`;

async function exportText(id: string, cookie: string): Promise<void> {
  const res = await send('GET', `/api/cloud/docs/${id}/export?format=oak`, cookie);
  const text = await res.text();
  if (!res.ok || !text.startsWith('flow')) throw new Error(`La descarga .oak falló (${res.status}): ${text.slice(0, 300)}`);
  ok(`descarga el .oak (${text.length} letras)`);
}
async function open(id: string, cookie: string): Promise<DocConnection> {
  const connection = connectDoc(base, id, { cookie });
  await connection.synced;
  return connection;
}

const cookie = await login();
const { id } = await json<{ id: string }>('POST', '/api/cloud/docs', cookie, { title: FLOW.title, format: 'json', content: FLOW });
ok(`documento ${id}`);

const [ana, beto] = await Promise.all([open(id, cookie), open(id, cookie)]);
ana.doc.getMap('doc').set('title', 'Cambio de Ana');
beto.doc.getMap('meta').set('title', 'Cambio de Beto');
const want = 'Cambio de Ana / Cambio de Beto';
await until(() => titles(ana) === want && titles(beto) === want, 'los dos editores no ven los mismos cambios');
await Promise.all([ana.flush(), beto.flush()]);
ana.close();
beto.close();
ok('dos editores en vivo ven los cambios del otro');

await exportText(id, cookie);

if (values.restart) {
  execSync(values.restart, { stdio: 'inherit' });
  await until(() => fetch(`${base}/api/cloud/config`).then((r) => r.ok, () => false), 'el servidor no volvió', 90_000);
  const again = await open(id, cookie);
  const after = titles(again);
  again.close();
  if (after !== want) throw new Error(`Tras reiniciar el documento dice "${after}" (esperaba "${want}").`);
  ok('el documento sigue igual tras reiniciar el servidor');
}
console.log(`Listo: ${base} funciona.`);
process.exit(0);
