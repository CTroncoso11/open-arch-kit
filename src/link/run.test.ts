import { mkdtemp, readFile, rename, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseDiagram } from 'oak-format/engine/render/index.js';
import { OutsideFailure } from '../effects.js';
import { linkUsage, parseLinkArgs } from './args.js';
import { MemorySink } from './memory-sink.js';
import { GONE_MARK, RELATION_GONE_MARK } from './merge.js';
import { runLink } from './run.js';

const SERVER = 'http://localhost:4999';
let repo: string;
let name: string;

async function put(path: string, content: string): Promise<void> {
  await mkdir(join(repo, path, '..'), { recursive: true });
  await writeFile(join(repo, path), content);
}

beforeEach(async () => {
  repo = await mkdtemp(join(tmpdir(), 'oak-link-'));
  name = basename(repo);
  await put('package.json', JSON.stringify({ name: 'shop', dependencies: { pg: '^8' } }));
  await put('src/orders/order.ts', "import { Pool } from 'pg';\nexport class Order { lines: Line[] = []; }\nexport class Line {}\n");
  await put('src/users/user.ts', "import { Order } from '../orders/order.js';\nexport class User { orders: Order[] = []; }\n");
});
afterEach(async () => {
  // A pass that fails at once leaves git running in the folder for a moment.
  await rm(repo, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const quiet = (): void => undefined;

describe('runLink', () => {
  it('remembers each created document at once, so a run that stops halfway does not create it again', async () => {
    class FailingSink extends MemorySink {
      override async create(title: string, format: 'json' | 'oak', content: Parameters<MemorySink['create']>[2]): Promise<string> {
        if (this.docs.size > 0) throw new Error('POST /api/cloud/docs: HTTP 429');
        return super.create(title, format, content);
      }
    }
    await expect(runLink({ repo, to: SERVER, sink: new FailingSink(), log: quiet })).rejects.toThrow('429');
    const links: unknown = JSON.parse(await readFile(join(repo, '.open-arch-kit', 'link.json'), 'utf8'));
    expect(links).toEqual({ version: 1, servers: { [SERVER]: { arch: 'doc-1' } } });
  });

  it('creates the documents once and updates them on the next run', async () => {
    const sink = new MemorySink();
    const first = await runLink({ repo, to: SERVER, sink, log: quiet });
    expect(first.docs.map((d) => [d.key, d.title, d.created])).toEqual([
      ['arch', `${name} · Arquitectura`, true],
      ['classes', `${name} · Clases`, true],
    ]);
    expect(sink.docs.size).toBe(2);
    const links: unknown = JSON.parse(await readFile(join(repo, '.open-arch-kit', 'link.json'), 'utf8'));
    expect(links).toEqual({ version: 1, servers: { [SERVER]: { arch: 'doc-1', classes: 'doc-2' } } });
    for (const doc of sink.docs.values()) {
      expect(() => parseDiagram(doc.content)).not.toThrow();
      expect(doc.meta.source).toMatchObject({ repo: name });
    }

    const classes = sink.docs.get('doc-2');
    if (!classes) throw new Error('sin doc de clases');
    classes.content.positions = { Order: { x: 5, y: 6 } };
    await put('src/users/user.ts', 'export class User {}\nexport class Admin extends User {}\n');

    const second = await runLink({ repo, to: SERVER, sink, log: quiet });
    expect(second.docs.map((d) => [d.id, d.created])).toEqual([
      ['doc-1', false],
      ['doc-2', false],
    ]);
    expect(sink.docs.size).toBe(2);
    expect(sink.calls.filter((c) => c.startsWith('create'))).toHaveLength(2);
    expect(classes.content.positions).toEqual({ Order: { x: 5, y: 6 } });
    expect(JSON.stringify(classes.content)).toContain('Admin');
    expect(second.summary).toContain(`Actualizado: ${name} · Clases (doc-2)`);
  });

  it.each([false, true])('leaves a document it cannot read as it is and says so (propose: %s)', async (propose) => {
    const sink = new MemorySink();
    await runLink({ repo, to: SERVER, sink, log: quiet });
    const classes = sink.docs.get('doc-2');
    if (!classes) throw new Error('sin doc de clases');
    const mine = { ...classes.content, format: 2, colors: { marca: 'rojizo' }, positions: { Order: { x: 5, y: 6 } } };
    classes.content = structuredClone(mine);

    const again = await runLink({ repo, to: SERVER, sink, log: quiet, propose });
    expect(classes.content).toEqual(mine);
    expect(again.summary).toContain(`No se cambió: ${name} · Clases (doc-2)`);
  });

  it('keeps using an existing .diagram-kit/link.json from before the rename, without creating .open-arch-kit', async () => {
    const sink = new MemorySink();
    await runLink({ repo, to: SERVER, sink, log: quiet, only: 'arch' });
    await rename(join(repo, '.open-arch-kit'), join(repo, '.diagram-kit'));
    const doc = sink.docs.get('doc-1');
    if (!doc) throw new Error('sin doc de arquitectura');
    doc.title = 'Renombrado a mano';
    const again = await runLink({ repo, to: SERVER, sink, log: quiet, only: 'arch' });
    expect(again.docs.map((d) => [d.id, d.created])).toEqual([['doc-1', false]]);
    await expect(readFile(join(repo, '.open-arch-kit', 'link.json'), 'utf8')).rejects.toThrow();
    const links: unknown = JSON.parse(await readFile(join(repo, '.diagram-kit', 'link.json'), 'utf8'));
    expect(links).toEqual({ version: 1, servers: { [SERVER]: { arch: 'doc-1' } } });
  });

  it('finds a document by title when link.json is missing, and honours --only', async () => {
    const sink = new MemorySink();
    await runLink({ repo, to: SERVER, sink, log: quiet, only: 'classes' });
    expect([...sink.docs.values()].map((d) => d.title)).toEqual([`${name} · Clases`]);
    await rm(join(repo, '.open-arch-kit'), { recursive: true });
    const again = await runLink({ repo, to: SERVER, sink, log: quiet, only: 'classes' });
    expect(again.docs).toEqual([{ key: 'classes', id: 'doc-1', title: `${name} · Clases`, created: false }]);
    expect(sink.docs.size).toBe(1);
  });

  it('marks a per-module class document obsolete when its module is gone, and revives it when it returns', async () => {
    await put('src/billing/invoice.ts', 'export class Invoice {}\n');
    const sink = new MemorySink();
    const first = await runLink({ repo, to: SERVER, sink, log: quiet, only: 'classes', maxClasses: 1 });
    const users = first.docs.find((d) => d.key.endsWith('users'));
    if (!users) throw new Error(`sin doc de users: ${first.docs.map((d) => d.key).join()}`);
    expect(first.docs.map((d) => d.key)).toEqual(['classes:src/billing', 'classes:src/orders', 'classes:src/users']);

    await rm(join(repo, 'src', 'users'), { recursive: true });
    const second = await runLink({ repo, to: SERVER, sink, log: quiet, only: 'classes', maxClasses: 1 });
    expect(second.obsolete).toEqual([{ key: users.key, id: users.id, title: `${users.title} · obsoleto`, created: false }]);
    expect(second.summary).toContain(`Obsoleto: ${users.title} · obsoleto (${users.id})`);
    const marked = sink.docs.get(users.id);
    expect(marked).toMatchObject({ title: `${users.title} · obsoleto`, meta: { obsolete: true, title: `${users.title} · obsoleto` } });
    expect(JSON.stringify(marked?.content)).toContain('User');

    const third = await runLink({ repo, to: SERVER, sink, log: quiet, only: 'classes', maxClasses: 1 });
    expect(third.obsolete).toEqual([]);
    expect(sink.calls.filter((c) => c === `rename ${users.id}`)).toHaveLength(1);

    await put('src/users/user.ts', 'export class User {}\n');
    const fourth = await runLink({ repo, to: SERVER, sink, log: quiet, only: 'classes', maxClasses: 1 });
    expect(fourth.docs.find((d) => d.id === users.id)).toMatchObject({ title: users.title, created: false });
    expect(sink.docs.get(users.id)).toMatchObject({ title: users.title, meta: { obsolete: false } });
  });

  it('adds a data document when the repository has a data model, and marks it obsolete when the model is gone', async () => {
    await put('db/migrations/001.sql', 'CREATE TABLE users (id int PRIMARY KEY);\nCREATE TABLE orders (id int PRIMARY KEY, user_id int NOT NULL REFERENCES users (id));\n');
    const sink = new MemorySink();
    const first = await runLink({ repo, to: SERVER, sink, log: quiet });
    expect(first.docs.map((d) => [d.key, d.title])).toEqual([
      ['arch', `${name} · Arquitectura`],
      ['classes', `${name} · Clases`],
      ['er', `${name} · Datos`],
    ]);
    const er = first.docs[2];
    if (!er) throw new Error('sin doc de datos');
    const doc = sink.docs.get(er.id);
    expect(doc?.content).toMatchObject({ type: 'er', relations: [{ from: 'users', to: 'orders' }] });
    expect(() => parseDiagram(doc?.content ?? {})).not.toThrow();

    await rm(join(repo, 'db'), { recursive: true });
    const onlyClasses = await runLink({ repo, to: SERVER, sink, log: quiet, only: 'classes' });
    expect(onlyClasses.obsolete).toEqual([]);
    const second = await runLink({ repo, to: SERVER, sink, log: quiet });
    expect(second.obsolete).toEqual([{ key: 'er', id: er.id, title: `${er.title} · obsoleto`, created: false }]);

    await put('db/schema.sql', 'CREATE TABLE users (id int PRIMARY KEY);\n');
    const third = await runLink({ repo, to: SERVER, sink, log: quiet, only: 'er' });
    expect(third.docs).toEqual([{ key: 'er', id: er.id, title: er.title, created: false }]);
    expect(sink.docs.get(er.id)).toMatchObject({ title: er.title, meta: { obsolete: false } });
    expect(JSON.stringify(sink.docs.get(er.id)?.content)).toContain('ya no está');
  });

  it('with --only er and no data model, says so and creates nothing', async () => {
    const sink = new MemorySink();
    const lines: string[] = [];
    const result = await runLink({ repo, to: SERVER, sink, log: (l) => lines.push(l), only: 'er' });
    expect(result.docs).toEqual([]);
    expect(sink.docs.size).toBe(0);
    expect(lines.join('\n')).toContain('No se encontró un modelo de datos');
  });

  it('with watch, proposes again after a file changes and stops on abort', async () => {
    const sink = new MemorySink();
    const stop = new AbortController();
    const lines: string[] = [];
    const running = runLink({ repo, to: SERVER, sink, watch: true, signal: stop.signal, debounceMs: 50, pollMs: 50, log: (l) => lines.push(l) });
    await expect.poll(() => lines.some((l) => l.startsWith('Vigilando'))).toBe(true);
    await put('src/users/user.ts', 'export class User {}\nexport class Guest extends User {}\n');
    const proposed = (): boolean => [...sink.docs.values()].some((d) => JSON.stringify(d.meta.proposal ?? null).includes('Guest'));
    await expect.poll(proposed, { timeout: 10_000 }).toBe(true);
    stop.abort();
    const result = await running;
    expect(lines).toContain(`Vigilando ${repo}. Los cambios quedan como propuestas en el panel.`);
    expect(result.runs).toBeGreaterThan(1);
    expect(sink.docs.size).toBe(2);
    expect([...sink.docs.values()].some((d) => JSON.stringify(d.content).includes('Guest'))).toBe(false);
  });

  describe('with watch, when a pass fails', () => {
    /** Fails its list `times` times after the first pass, like a server that restarts. */
    class DownSink extends MemorySink {
      lists = 0;
      constructor(
        private readonly times: number,
        private readonly transient: boolean,
      ) {
        super();
      }
      override async list(): ReturnType<MemorySink['list']> {
        const n = ++this.lists;
        if (n > 1 && n <= this.times + 1) throw new OutsideFailure({ message: 'servidor caído', transient: this.transient });
        return super.list();
      }
    }

    async function changeWhileDown(sink: DownSink): Promise<{ lines: string[]; stop: () => Promise<number> }> {
      const controller = new AbortController();
      const lines: string[] = [];
      const running = runLink({ repo, to: SERVER, sink, watch: true, signal: controller.signal, debounceMs: 50, pollMs: 50, retryMs: 20, log: (l) => lines.push(l) });
      await expect.poll(() => lines.some((l) => l.startsWith('Vigilando'))).toBe(true);
      await put('src/users/user.ts', 'export class User {}\nexport class Guest extends User {}\n');
      await expect.poll(() => lines.some((l) => l.startsWith('Error al actualizar: servidor caído')), { timeout: 10_000 }).toBe(true);
      return { lines, stop: async () => (controller.abort(), (await running).runs) };
    }

    it('sends the change once the server is back, without waiting for another change', async () => {
      const sink = new DownSink(3, true);
      const { stop } = await changeWhileDown(sink);
      await expect.poll(() => JSON.stringify([...sink.docs.values()].map((d) => d.meta.proposal ?? null)).includes('Guest'), { timeout: 10_000 }).toBe(true);
      expect(await stop()).toBeGreaterThan(1);
      expect(sink.docs.size).toBe(2);
    });

    it('waits for the next change when trying again makes no sense', async () => {
      const sink = new DownSink(1, false);
      const { stop } = await changeWhileDown(sink);
      const { lists } = sink;
      await new Promise((done) => setTimeout(done, 200));
      expect(sink.lists).toBe(lists);
      await stop();
    });

    it('stops at once while it waits to try again', async () => {
      const { stop } = await changeWhileDown(new DownSink(1000, true));
      expect(await stop()).toBe(1);
    });
  });
  it('with --propose, leaves existing documents alone and writes the merged result as their proposal', async () => {
    const sink = new MemorySink();
    await runLink({ repo, to: SERVER, sink, log: quiet, only: 'classes' });
    const doc = sink.docs.get('doc-1');
    if (!doc) throw new Error('sin doc de clases');
    doc.content.positions = { Order: { x: 5, y: 6 } };
    const before = structuredClone(doc.content);

    await put('src/users/user.ts', "import { Order } from '../orders/order.js';\nexport class User { orders: Order[] = []; }\nexport class Admin extends User {}\n");
    const first = await runLink({ repo, to: SERVER, sink, log: quiet, only: 'classes', propose: true });
    expect(doc.content).toEqual(before);
    expect(first.docs).toEqual([{ key: 'classes', id: 'doc-1', title: `${name} · Clases`, created: false, proposed: 3 }]);
    expect(first.summary).toContain(`Propuesta: ${name} · Clases (doc-1) · 3 cambios`);
    expect(doc.meta.proposal).toMatchObject({ source: { repo: name }, summary: { added: 2, removed: 0, changed: 1 } });
    expect(JSON.stringify(doc.meta.proposal)).toContain('Admin');
    expect(doc.meta.proposal).not.toHaveProperty('content.positions');

    await put('src/users/user.ts', "import { Order } from '../orders/order.js';\nexport class User { orders: Order[] = []; }\nexport class Guest extends User {}\n");
    await runLink({ repo, to: SERVER, sink, log: quiet, only: 'classes', propose: true });
    expect(JSON.stringify(doc.meta.proposal)).toContain('Guest');
    expect(JSON.stringify(doc.meta.proposal)).not.toContain('Admin');

    await put('src/users/user.ts', "import { Order } from '../orders/order.js';\nexport class User { orders: Order[] = []; }\n");
    const same = await runLink({ repo, to: SERVER, sink, log: quiet, only: 'classes', propose: true });
    expect(same.summary).toContain(`Sin cambios: ${name} · Clases (doc-1)`);
    expect(doc.meta.proposal).toBeNull();

    await put('src/users/user.ts', 'export class User {}\nexport class Admin extends User {}\n');
    await runLink({ repo, to: SERVER, sink, log: quiet, only: 'classes', propose: true });
    expect(doc.meta.proposal).not.toBeNull();
    await runLink({ repo, to: SERVER, sink, log: quiet, only: 'classes' });
    expect(doc.meta.proposal).toBeNull();
    expect(JSON.stringify(doc.content)).toContain('Admin');
    expect(doc.content.positions).toEqual({ Order: { x: 5, y: 6 } });
  });
});

describe('runLink over more files than it reads', () => {
  it('adds what is new and takes nothing away', async () => {
    await put('schema.sql', 'CREATE TABLE item (id int PRIMARY KEY);');
    await put('src/web/page.ts', "import { User } from '../users/user.js';\nexport class Page {}\n");
    const sink = new MemorySink();
    await runLink({ repo, to: SERVER, sink, log: quiet });
    const before = new Map([...sink.docs].map(([id, doc]) => [id, structuredClone(doc)]));

    // These come first, so what was in the diagram is what the limit leaves out.
    await mkdir(join(repo, 'aaa'));
    await Promise.all(Array.from({ length: 4000 }, (_, i) => writeFile(join(repo, 'aaa', `f${i}.ts`), i === 0 ? 'export class Fresh {}\n' : '')));
    await rm(join(repo, 'schema.sql'));
    const said: string[] = [];
    const { summary, obsolete, warning } = await runLink({ repo, to: SERVER, sink, log: (line) => said.push(line) });

    expect(obsolete).toEqual([]);
    expect(summary).toContain('se leyeron solo 4000');
    expect(warning).toContain('se leyeron solo 4000');
    expect(said.join()).toContain('se leyeron solo 4000');
    for (const [id, doc] of before) {
      const now = sink.docs.get(id);
      expect(now?.title).toBe(doc.title);
      const [was, is] = [JSON.stringify(doc.content), JSON.stringify(now?.content)];
      for (const word of [GONE_MARK, RELATION_GONE_MARK, '"risk"']) expect(is).not.toContain(word);
      for (const [, name] of was.matchAll(/"id":"([^"]+)"/g)) expect(is).toContain(`"id":"${name}"`);
      for (const [, member] of was.matchAll(/"(\w+: [^"]+)"/g)) expect(is).toContain(member);
      const links = (text: string): number => [...text.matchAll(/"from":/g)].length;
      expect(links(is)).toBeGreaterThanOrEqual(links(was));
    }
    expect(JSON.stringify(sink.docs.get('doc-2')?.content)).toContain('Fresh');
  });
});

describe('parseLinkArgs', () => {
  it('reads options with defaults from the environment', () => {
    expect(parseLinkArgs(['./repo', '--watch', '--only', 'arch', '--name', 'Bot'], {})).toEqual({
      repo: './repo',
      to: 'http://localhost:4900',
      watch: true,
      only: 'arch',
      name: 'Bot',
    });
    expect(parseLinkArgs(['r', '--only', 'er'], {})).toMatchObject({ only: 'er' });
    expect(parseLinkArgs(['r', '--max-files', '20'], {})).toMatchObject({ maxFiles: 20 });
    expect(() => parseLinkArgs(['r', '--max-files', '0'], {})).toThrow(/--max-files/);
    expect(parseLinkArgs(['r', '--propose'], {})).toMatchObject({ propose: true });
    expect(parseLinkArgs(['r', '--watch', '--apply'], {})).toMatchObject({ watch: true, propose: false });
    expect(parseLinkArgs(['r'], { OAK_SERVER_URL: 'https://oak.example.com', OAK_TOKEN: 't1' })).toEqual({ repo: 'r', to: 'https://oak.example.com', token: 't1', watch: false });
    expect(parseLinkArgs(['r', '--to', 'http://h:1', '--token', 'x'], { OAK_TOKEN: 'env' })).toMatchObject({ to: 'http://h:1', token: 'x' });
  });

  it('rejects wrong arguments in Spanish', () => {
    expect(() => parseLinkArgs([], {})).toThrow(/Falta la carpeta/);
    expect(() => parseLinkArgs(['r', '--only', 'x'], {})).toThrow(/--only acepta/);
    expect(() => parseLinkArgs(['r', '--to', 'nada'], {})).toThrow(/URL válida/);
    expect(() => parseLinkArgs(['a', 'b'], {})).toThrow(/Sobran/);
    expect(() => parseLinkArgs(['r', '--propose', '--apply'], {})).toThrow(/--propose o --apply/);
    expect(linkUsage).toContain('open-arch-kit link <repo>');
    expect(linkUsage).toContain('--only arch|classes|er');
  });
});
