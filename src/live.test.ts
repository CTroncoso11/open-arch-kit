import { existsSync } from 'node:fs';
import { readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { closeBrowser } from './browser.js';
import { AgentEditResultSchema, AgentShotInfoSchema, PanelStateSchema, readDiscovery, removeDiscovery, writeDiscovery, type PanelReport } from './canvas.js';
import { ConvertTargetSchema } from './cli-options.js';
import { SqlDialectSchema } from './convert/to-sql/dialects.js';
import { convertSource, drawSource } from './draw-source.js';
import { failureOf } from 'oak-format/engine/failure.js';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import { EXAMPLES, SAMPLES, exampleText, makeWorkspace, removeWorkspace } from './integration-helpers.js';
import { STARTER_TYPES } from './live-data.js';
import { GestureMessageSchema, MAX_GESTURE_CHARS, RelayedGestureSchema, type GestureFrame, type GestureMessage } from './gesture.js';
import { startLive, type LiveServer } from './live.js';
import { insideRoot } from './live-source.js';
import { renderBoxes } from './mcp/boxes.js';
import { align, isObject } from './model/index.js';
import { loadSource } from './source.js';
import { WEB_DIR } from './root.js';
import { DIAGRAM_TYPES } from 'oak-format/engine/types.js';

const LiveFileSchema = z.object({
  path: z.string(),
  kind: z.string(),
  format: z.enum(['json', 'oak', 'mermaid', 'd2', 'structurizr']),
  title: z.string(),
  valid: z.boolean(),
});
const FilesSchema = z.object({ dir: z.string(), files: z.array(LiveFileSchema) });
const DiagnosticSchema = z.object({ line: z.number().int().positive(), col: z.number().int().positive(), message: z.string() });
const SpecErrorSchema = z.object({ error: z.string(), errors: z.array(DiagnosticSchema).min(1) });
const ErrorSchema = z.object({ error: z.string() });
const DiagramMetaSchema = z.object({
  kind: z.enum(DIAGRAM_TYPES),
  nodes: z.number().int().nonnegative(),
  edges: z.number().int().nonnegative(),
  width: z.number().positive(),
  height: z.number().positive(),
});
const ConvertSchema = z.object({ text: z.string(), losses: z.array(z.string()), from: z.string() });
const DiscoverDbSchema = z.object({
  text: z.string(),
  name: z.string(),
  dialect: z.enum(['postgres', 'mysql', 'mariadb', 'sqlite', 'sqlserver']),
  warnings: z.array(z.string()),
});
const CountsSchema = z.object({ categories: z.array(z.unknown()).optional(), series: z.array(z.unknown()).optional(), entities: z.array(z.unknown()).optional(), relations: z.array(z.unknown()).optional() });


let dir = '';
let live: LiveServer;
let flowText = '';
const DISCOVERY = join(tmpdir(), `oak-live-test-${process.pid}.json`);

const api = (path: string, init?: RequestInit): Promise<Response> => fetch(new URL(path, live.url), init);
const send = (method: string, path: string, body: unknown): Promise<Response> =>
  api(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const listFiles = async (): Promise<z.infer<typeof FilesSchema>> => FilesSchema.parse(await (await api('/api/files')).json());

beforeAll(async () => {
  flowText = await exampleText('flow');
  dir = await makeWorkspace(EXAMPLES, {
    'diagram.oak': SAMPLES.flowOak,
    'import.mmd': SAMPLES.flowMmd,
    'net.d2': SAMPLES.d2,
    'model.dsl': SAMPLES.structurizr,
    'broken.json': SAMPLES.invalidJsonSyntax,
    'settings.json': '{ "name": "no es un diagrama" }\n',
    'notes.txt': 'flow\n',
    'nested/deep.json': flowText,
    'node_modules/pkg/skip.json': flowText,
    'out/skip.json': flowText,
  });
  live = await startLive({ dir, port: 0, discovery: DISCOVERY });
});

afterAll(async () => {
  await live?.close();
  await closeBrowser();
  await removeWorkspace(dir);
});

describe('GET /api/files', () => {
  it('lists every supported extension with kind, format, title and validity', async () => {
    const { files } = await listFiles();
    const byPath = new Map(files.map((f) => [f.path, f]));
    expect([...byPath.keys()].sort()).toEqual(
      ['broken.json', 'chart.json', 'diagram.oak', 'er.json', 'flow.json', 'gantt.json', 'import.mmd', 'model.dsl', 'nested/deep.json', 'net.d2', 'sequence.json', 'state.json'].sort(),
    );
    for (const name of EXAMPLES) expect(byPath.get(`${name}.json`)).toMatchObject({ format: 'json', valid: true });
    expect(byPath.get('flow.json')).toMatchObject({ kind: 'flow', title: 'Ingest: from message to price table' });
    expect(byPath.get('chart.json')).toMatchObject({ kind: 'chart', title: 'Sales by region' });
    expect(byPath.get('diagram.oak')).toMatchObject({ kind: 'flow', format: 'oak', title: 'Mini', valid: true });
    expect(byPath.get('import.mmd')).toMatchObject({ kind: 'flow', format: 'mermaid', valid: true });
    expect(byPath.get('net.d2')).toMatchObject({ format: 'd2', valid: true });
    expect(byPath.get('model.dsl')).toMatchObject({ format: 'structurizr', valid: true });
  });

  it('marks unparseable JSON as invalid', async () => {
    const { files } = await listFiles();
    expect(files.find((f) => f.path === 'broken.json')).toMatchObject({ format: 'json', valid: false });
  });

  it('ignores unsupported extensions, non-diagram JSON and skipped folders', async () => {
    const paths = (await listFiles()).files.map((f) => f.path);
    expect(paths).not.toContain('notes.txt');
    expect(paths).not.toContain('settings.json');
    expect(paths.some((p) => p.startsWith('node_modules/') || p.startsWith('out/'))).toBe(false);
  });
});

describe('/api/source', () => {
  it('returns the raw text of a file', async () => {
    const res = await api('/api/source?file=diagram.oak');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/^text\/plain/);
    expect(await res.text()).toBe(SAMPLES.flowOak);
  });

  it('requires the file parameter', async () => {
    expect((await api('/api/source')).status).toBe(400);
  });

  it('rejects reading outside the watched folder', async () => {
    expect((await api(`/api/source?file=${encodeURIComponent('../outside.json')}`)).status).toBe(403);
  });

  it.each(['saved.json', 'nested/saved.oak'])('writes %s', async (file) => {
    const body = file.endsWith('.json') ? flowText : SAMPLES.flowOak;
    const res = await send('PUT', '/api/source', { file, text: body });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(await readFile(join(dir, file), 'utf8')).toBe(body);
  });

  it.each(['import.mmd', 'net.d2', 'model.dsl', 'notes.txt'])('refuses to save %s', async (file) => {
    const res = await send('PUT', '/api/source', { file, text: 'x' });
    expect(res.status).toBe(400);
    ErrorSchema.parse(await res.json());
  });

  it.each([
    ['a parent-relative path', '../escape.json'],
    ['a nested parent-relative path', 'nested/../../escape.json'],
    ['an absolute path', join(tmpdir(), 'oak-it-absolute-escape.json')],
  ])('refuses %s with 403', async (_label, file) => {
    const res = await send('PUT', '/api/source', { file, text: '{}' });
    expect(res.status).toBe(403);
    expect(existsSync(join(dir, '..', 'escape.json'))).toBe(false);
    expect(existsSync(join(tmpdir(), 'oak-it-absolute-escape.json'))).toBe(false);
  });

  it('rejects a body that is not JSON', async () => {
    const res = await api('/api/source', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: 'no json' });
    expect(res.status).toBe(400);
  });

  it.each(['.env', '.git/config', '.claude/settings.json', 'node_modules/pkg/skip.json', 'notes.txt'])('does not read %s', async (file) => {
    const res = await api(`/api/source?file=${encodeURIComponent(file)}`);
    expect(res.status).toBe(403);
  });

  it('does not overwrite a JSON file that is not a diagram', async () => {
    const res = await send('PUT', '/api/source', { file: 'settings.json', text: flowText });
    expect(res.status).toBe(403);
    expect(await readFile(join(dir, 'settings.json'), 'utf8')).toBe('{ "name": "no es un diagrama" }\n');
  });

  it('refuses a save whose base is no longer the text on disk', async () => {
    await writeFile(join(dir, 'base.json'), flowText);
    const stale = await send('PUT', '/api/source', { file: 'base.json', text: flowText.replace('Ingest', 'Panel'), base: 'otra cosa' });
    expect(stale.status).toBe(409);
    expect(await readFile(join(dir, 'base.json'), 'utf8')).toBe(flowText);
    const fresh = await send('PUT', '/api/source', { file: 'base.json', text: flowText.replace('Ingest', 'Panel'), base: flowText });
    expect(fresh.status).toBe(200);
  });

  it('rejects a body that does not match the schema', async () => {
    expect((await send('PUT', '/api/source', { file: '' })).status).toBe(400);
  });
});

describe('drawSource over panel files', () => {
  const draw = (file: string, text: string, page?: string) => {
    const abs = join(dir, file);
    return drawSource({ file: abs, text, ...(page === undefined ? {} : { page }) }, insideRoot(dir)(abs));
  };

  const failureFrom = async (work: () => Promise<unknown>): Promise<ReturnType<typeof failureOf>> => {
    try {
      await work();
    } catch (err) {
      return failureOf(err);
    }
    throw new Error('work did not fail');
  };

  it.each(EXAMPLES)('renders %s.json with its meta', async (name) => {
    const text = await exampleText(name);
    const out = await draw(`${name}.json`, text);
    expect(out.html).toContain('<svg');
    const meta = DiagramMetaSchema.parse(out.meta);
    expect(meta.kind).toBe(JSON.parse(text).type);
    expect(meta.nodes).toBeGreaterThan(0);
  });

  it('counts flow nodes and edges', async () => {
    const spec = z.object({ nodes: z.array(z.unknown()), edges: z.array(z.unknown()) }).parse(JSON.parse(flowText));
    const out = await draw('flow.json', flowText);
    expect(DiagramMetaSchema.parse(out.meta)).toMatchObject({ kind: 'flow', nodes: spec.nodes.length, edges: spec.edges.length });
  });

  it.each([
    ['chart', 'categories', 'series'],
    ['er', 'entities', 'relations'],
  ] as const)('counts %s %s and %s', async (name, nodesKey, edgesKey) => {
    const text = await exampleText(name);
    const spec = CountsSchema.parse(JSON.parse(text));
    const out = await draw(`${name}.json`, text);
    expect(DiagramMetaSchema.parse(out.meta)).toMatchObject({ kind: name, nodes: spec[nodesKey]?.length, edges: spec[edgesKey]?.length });
  });

  it.each([
    ['diagram.oak', SAMPLES.flowOak],
    ['import.mmd', SAMPLES.flowMmd],
  ])('renders %s', async (file, text) => {
    const out = await draw(file, text);
    expect(DiagramMetaSchema.parse(out.meta)).toMatchObject({ kind: 'flow', nodes: 2, edges: 1 });
  });

  it.each([
    ['broken JSON syntax', 'bad.json', SAMPLES.invalidJsonSyntax, undefined],
    ['a schema error in JSON', 'bad.json', SAMPLES.invalidSchemaJson, 3],
    ['a .oak syntax error', 'bad.oak', SAMPLES.brokenOak, 2],
    ['a .oak reference to a missing node', 'bad.oak', SAMPLES.danglingOak, 4],
  ])('answers 422 with line diagnostics for %s', async (_label, file, text, line) => {
    const failure = await failureFrom(() => draw(file, text));
    expect(failure.status).toBe(422);
    const body = SpecErrorSchema.parse(failure);
    if (line !== undefined) expect(body.errors.map((e) => e.line)).toContain(line);
  });

  it('rejects an unsupported file extension', async () => {
    expect((await failureFrom(() => draw('x.txt', 'flow'))).status).toBe(400);
  });
});

describe('GET /api/render', () => {
  it('renders a file from disk as HTML', async () => {
    const res = await api('/api/render?file=flow.json');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/^text\/html/);
  });
});

describe('POST /api/new', () => {
  const PathSchema = z.object({ path: z.string() });
  const cases = STARTER_TYPES.flatMap((type) => (['json', 'oak'] as const).map((format) => [type, format] as const));

  it.each(cases)('creates a %s starter as %s', async (type, format) => {
    const res = await send('POST', '/api/new', { name: `Nuevo ${type} ${format}`, type, format });
    expect(res.status).toBe(201);
    const ext = format;
    const { path } = PathSchema.parse(await res.json());
    expect(path).toBe(`Nuevo ${type} ${format}.${ext}`);
    const text = await readFile(join(dir, path), 'utf8');
    expect(loadSource(text, ext).errors).toEqual([]);
    const abs = join(dir, path);
    const out = await drawSource({ file: abs, text }, insideRoot(dir)(abs));
    expect(out.html).toContain('<svg');
  });

  it('defaults to JSON', async () => {
    const res = await send('POST', '/api/new', { name: 'por defecto', type: 'flow' });
    expect(PathSchema.parse(await res.json()).path).toBe('por defecto.json');
  });

  it('numbers a repeated name, whatever the format, without touching the first file', async () => {
    const create = async (format: 'json' | 'oak'): Promise<string> => PathSchema.parse(await (await send('POST', '/api/new', { name: 'Repetido', type: 'flow', format })).json()).path;
    expect(await create('oak')).toBe('Repetido.oak');
    const before = await readFile(join(dir, 'Repetido.oak'), 'utf8');
    expect(await create('json')).toBe('Repetido (2).json');
    expect(await create('oak')).toBe('Repetido (3).oak');
    expect(await readFile(join(dir, 'Repetido.oak'), 'utf8')).toBe(before);
  });

  it('gives each of several requests at once its own file', async () => {
    const made = await Promise.all(Array.from({ length: 5 }, () => send('POST', '/api/new', { name: 'A la vez', type: 'flow', format: 'oak' })));
    const paths = await Promise.all(made.map(async (res) => PathSchema.parse(await res.json()).path));
    expect(paths.sort()).toEqual(['A la vez (2).oak', 'A la vez (3).oak', 'A la vez (4).oak', 'A la vez (5).oak', 'A la vez.oak']);
  });

  it('a starter that shows a title shows the name of the file', async () => {
    const { path } = PathSchema.parse(await (await send('POST', '/api/new', { name: 'Charla', type: 'pages' })).json());
    expect(JSON.parse(await readFile(join(dir, path), 'utf8'))).toMatchObject({ title: 'Charla' });
  });

  it.each([
    ['Ñandú Flujo Principal.json', 'Ñandú Flujo Principal.json'],
    ['  Mi  Diagrama!! ', 'Mi Diagrama!!.json'],
    ['../../fuera', 'fuera.json'],
    ['???', 'Nuevo diagrama.json'],
  ])('makes the name %j the file %s', async (name, expected) => {
    const res = await send('POST', '/api/new', { name, type: 'flow' });
    expect(res.status).toBe(201);
    expect(PathSchema.parse(await res.json()).path).toBe(expected);
    expect(existsSync(join(dir, expected))).toBe(true);
  });

  it.each([
    ['an unknown type', { name: 'x', type: 'pie' }],
    ['an empty name', { name: '   ', type: 'flow' }],
    ['an unknown format', { name: 'x', type: 'flow', format: 'mermaid' }],
  ])('rejects %s with 400', async (_label, body) => {
    expect((await send('POST', '/api/new', body)).status).toBe(400);
  });
});

describe('convertSource', () => {
  const failureFrom = (body: Parameters<typeof convertSource>[0]): ReturnType<typeof failureOf> => {
    try {
      convertSource(body);
    } catch (err) {
      return failureOf(err);
    }
    throw new Error('convertSource did not fail');
  };

  it('converts JSON to .oak', () => {
    const out = ConvertSchema.parse(convertSource({ text: flowText, file: 'flow.json', to: 'oak' }));
    expect(out.from).toBe('json');
    expect(out.losses).toEqual([]);
    expect(out.text).toMatch(/^flow\b/);
    expect(loadSource(out.text, 'oak').errors).toEqual([]);
  });

  it('converts Mermaid to .oak and reports what was lost', () => {
    const out = ConvertSchema.parse(convertSource({ text: SAMPLES.lossyMmd, file: 'x.mmd', to: 'oak' }));
    expect(out.from).toBe('mermaid');
    expect(out.text).toMatch(/^flow\b/);
    expect(out.losses.length).toBeGreaterThan(0);
  });

  it('sniffs the source format when no file name is given', () => {
    const out = ConvertSchema.parse(convertSource({ text: SAMPLES.flowMmd, to: 'json' }));
    expect(out.from).toBe('mermaid');
    expect(z.object({ type: z.literal('flow') }).safeParse(JSON.parse(out.text)).success).toBe(true);
  });

  it.each([
    ['d2', SAMPLES.d2, 'net.d2'],
    ['structurizr', SAMPLES.structurizr, 'model.dsl'],
  ])('imports %s', (from, text, file) => {
    const out = ConvertSchema.parse(convertSource({ text, file, to: 'json' }));
    expect(out.from).toBe(from);
    expect(JSON.parse(out.text)).toHaveProperty('type');
  });

  it('converts JSON to Mermaid', () => {
    const out = ConvertSchema.parse(convertSource({ text: flowText, file: 'flow.json', to: 'mermaid' }));
    expect(out.text).toMatch(/^flowchart LR$/m);
  });

  it('converts an ER diagram to SQL with a dialect', async () => {
    const out = ConvertSchema.parse(convertSource({ text: await exampleText('er'), file: 'er.json', to: 'sql', dialect: 'mysql' }));
    expect(out.from).toBe('json');
    expect(out.text).toContain('-- Generado por Oak · MySQL');
    expect(out.text).toContain('CREATE TABLE `category`');
  });

  it('defaults SQL conversion to PostgreSQL', async () => {
    const out = ConvertSchema.parse(convertSource({ text: await exampleText('er'), file: 'er.json', to: 'sql' }));
    expect(out.text).toContain('-- Generado por Oak · PostgreSQL');
    expect(out.text).toContain('CREATE TABLE "category"');
  });

  it('refuses non-ER diagrams to SQL with the Spanish message', () => {
    const body = ErrorSchema.parse(failureFrom({ text: flowText, file: 'flow.json', to: 'sql' }));
    expect(body.error).toBe('Solo los diagramas entidad-relación (er) se pueden convertir a SQL.');
  });

  it('rejects an unknown SQL dialect', () => {
    expect(SqlDialectSchema.safeParse('oracle').success).toBe(false);
  });

  it.each<[string, Parameters<typeof failureFrom>[0], number]>([
    ['broken .oak', { text: SAMPLES.brokenOak, from: 'oak', to: 'json' }, 2],
    ['a schema error on the way to Mermaid', { text: SAMPLES.invalidSchemaJson, file: 'x.json', to: 'mermaid' }, 3],
  ])('answers 422 with diagnostics for %s', (_label, body, line) => {
    const failure = failureFrom(body);
    expect(failure.status).toBe(422);
    expect(SpecErrorSchema.parse(failure).errors.map((e) => e.line)).toContain(line);
  });

  it('rejects an unknown target', () => {
    expect(ConvertTargetSchema.safeParse('d2').success).toBe(false);
  });

  it.each<[string, Parameters<typeof failureFrom>[0], string]>([
    ['several pages to Mermaid', { text: JSON.stringify({ type: 'pages', pages: [{ id: 'a', name: 'A', diagram: { file: 'flow.json' } }] }), file: 'x.json', to: 'mermaid' }, 'varias páginas'],
  ])('answers 400 for %s', (_label, body, hint) => {
    const failure = failureFrom(body);
    expect(failure.status).toBe(400);
    expect(ErrorSchema.parse(failure).error).toContain(hint);
  });
});

describe('POST /api/discover-db (local only)', () => {
  it('introspects a temp SQLite file and returns pretty ER JSON with name, dialect and warnings', async () => {
    const dbPath = join(dir, 'api-db.sqlite');
    const db = new DatabaseSync(dbPath);
    try {
      db.exec(`
        PRAGMA foreign_keys = ON;
        CREATE TABLE clientes (id INTEGER PRIMARY KEY, nombre TEXT NOT NULL);
        CREATE TABLE pedidos (
          id INTEGER PRIMARY KEY,
          cliente_id INTEGER NOT NULL,
          FOREIGN KEY (cliente_id) REFERENCES clientes (id)
        );
      `);
    } finally {
      db.close();
    }
    const res = await send('POST', '/api/discover-db', { sqlitePath: dbPath });
    expect(res.status).toBe(200);
    const out = DiscoverDbSchema.parse(await res.json());
    expect(out.name).toBe('api-db');
    expect(out.dialect).toBe('sqlite');
    expect(out.warnings).toEqual([]);
    expect(out.text).toContain('\n  "type": "er"');
    const spec = z.object({
      type: z.literal('er'),
      title: z.string(),
      entities: z.array(z.object({ id: z.string() })),
      relations: z.array(z.object({ from: z.string(), to: z.string() })),
    }).parse(JSON.parse(out.text));
    expect(spec.title).toBe('api-db · datos');
    expect(spec.entities.map((entity) => entity.id)).toEqual(['clientes', 'pedidos']);
    expect(spec.relations).toHaveLength(1);
  });

  it('accepts full and rejects one that is not a boolean', async () => {
    const dbPath = join(dir, 'api-full.sqlite');
    const db = new DatabaseSync(dbPath);
    try {
      db.exec('CREATE TABLE clientes (id INTEGER PRIMARY KEY)');
    } finally {
      db.close();
    }
    const res = await send('POST', '/api/discover-db', { sqlitePath: dbPath, full: true });
    expect(res.status).toBe(200);
    expect(DiscoverDbSchema.parse(await res.json()).text).toContain('clientes');
    expect((await send('POST', '/api/discover-db', { sqlitePath: dbPath, full: 'yes' })).status).toBe(400);
  });

  it('answers 400 for a missing source and masks URLs in errors', async () => {
    const missing = await send('POST', '/api/discover-db', {});
    expect(missing.status).toBe(400);
    expect(ErrorSchema.parse(await missing.json()).error).toContain('Falta la URL de conexión o la ruta de SQLite');
    const refused = await send('POST', '/api/discover-db', { url: 'postgres://usuario:Secreto-live@127.0.0.1:1/db' });
    expect(refused.status).toBe(400);
    expect(await refused.text()).not.toContain('Secreto-live');
  });

  it('is not for other computers of the network, not even with the key of the link', async () => {
    const shared = await startLive({ dir, port: 0, host: '0.0.0.0', discovery: join(dir, 'lan-discovery.json') });
    try {
      const [link] = shared.lanUrls;
      if (link === undefined) return;
      const cookie = (await fetch(link, { redirect: 'manual' })).headers.get('set-cookie')?.split(';')[0] ?? '';
      const post = (path: string, body: unknown): Promise<Response> => fetch(new URL(path, link), { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(body) });
      expect((await post('/api/discover-db', { sqlitePath: join(dir, 'api-db.sqlite') })).status).toBe(403);
      expect((await fetch(new URL('/api/files', link), { headers: { cookie } })).status).toBe(200);
    } finally {
      await shared.close();
    }
  });
});

it('answers 400 to an address that is not one, and goes on', async () => {
  const { hostname, port } = new URL(live.url);
  const answer = await new Promise<string>((ok) => {
    const socket = connect(Number(port), hostname, () => socket.write('GET *[ HTTP/1.1\r\nHost: x\r\n\r\n'));
    socket.once('data', (chunk: Buffer) => ok(chunk.toString('latin1')));
    socket.once('close', () => ok('closed'));
  });
  expect(answer).toContain(' 400 ');
  const odd = await new Promise<string>((ok) => {
    const socket = connect(Number(port), hostname, () => socket.write(`GET //[ HTTP/1.1\r\nHost: ${hostname}:${port}\r\n\r\n`));
    socket.once('data', (chunk: Buffer) => ok(chunk.toString('latin1')));
  });
  expect(odd).toContain('HTTP/1.1 ');
  expect((await api('/api/files')).status).toBe(200);
});

describe('GET /api/events', () => {
  it('emits a change event when a watched file is written', async () => {
    const events = await openEvents();
    try {
      expect(events.response.status).toBe(200);
      expect(events.response.headers.get('content-type')).toBe('text/event-stream');
      expect(await events.retry()).toBe(1000);
      await writeFile(join(dir, 'decoy-before.oak'), SAMPLES.flowOak, 'utf8');
      await events.until((e) => e.files.includes('decoy-before.oak'));
      await writeFile(join(dir, 'watched.oak'), SAMPLES.flowOak, 'utf8');
      const event = await events.until((e) => e.files.includes('watched.oak'));
      expect(event.entries.map((f) => f.path)).toContain('watched.oak');
    } finally {
      events.close();
    }
  });
});

describe('change events for the panel', () => {
  const titled = (title: string): string => flowText.replace('Ingest: from message to price table', title);
  const titleOf = (e: ChangeEvent, path: string): string | undefined => e.entries.find((f) => f.path === path)?.title;

  it("tags a tab's own save with its client and carries the new files list entries", async () => {
    await writeFile(join(dir, 'own.json'), flowText, 'utf8');
    const events = await openEvents();
    try {
      const saved = await send('PUT', '/api/source', { file: 'own.json', text: titled('Del panel'), base: flowText, client: 'tab-own' });
      expect(saved.status).toBe(200);
      const own = await events.until((e) => e.client === 'tab-own');
      expect(own).toMatchObject({ files: ['own.json'], entries: [{ path: 'own.json', kind: 'flow', title: 'Del panel', valid: true }] });

      await writeFile(join(dir, 'own.json'), titled('De fuera'), 'utf8');
      const outside = await events.until((e) => titleOf(e, 'own.json') === 'De fuera');
      expect(outside.client).toBeUndefined();
    } finally {
      events.close();
    }
  });

  it('announces a deleted file without its entry', async () => {
    await writeFile(join(dir, 'gone.json'), flowText, 'utf8');
    const events = await openEvents();
    try {
      await rm(join(dir, 'gone.json'));
      const gone = await events.until((e) => e.files.includes('gone.json') && titleOf(e, 'gone.json') === undefined);
      expect(gone.client).toBeUndefined();
    } finally {
      events.close();
    }
  });
});

describe('routing', () => {
  it('serves the built editor or explains that it is missing', async () => {
    const res = await api('/');
    if (res.status === 200) {
      expect(res.headers.get('content-type')).toMatch(/^text\/html/);
      expect(await res.text()).toMatch(/<html/i);
    } else {
      expect(res.status).toBe(503);
      expect(ErrorSchema.parse(await res.json()).error).toContain('build:web');
    }
  });

  it('keeps the lists of the editor in the browser cache, and a missing one is a 404', async () => {
    const data = join(WEB_DIR, 'data');
    const hash = existsSync(data) ? (await readdir(data))[0] : undefined;
    if (hash) expect((await api(`/data/${hash}/sprite.svg`)).headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect((await api('/data/no-existe/sprite.svg')).status).toBe(404);
  });
  it('answers 404 for a missing static file', async () => {
    expect((await api('/no-existe.js')).status).toBe(404);
  });

  it('answers 404 for an unknown API route', async () => {
    const res = await api('/api/nope');
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toMatch(/^text\/plain/);
  });

  it('answers 404 for a known path with the wrong method', async () => {
    expect((await api('/api/files', { method: 'DELETE' })).status).toBe(404);
  });

  it.each([
    ['POST', '/api/preview', { file: 'flow.json', text: flowText }],
    ['POST', '/api/convert', { text: flowText, file: 'flow.json', to: 'oak' }],
    ['GET', '/api/export?file=flow.json&format=svg', undefined],
    ['POST', '/api/export', { file: 'flow.json', text: flowText, format: 'svg' }],
    ['GET', '/api/export/formats', undefined],
    ['GET', '/api/vocab', undefined],
    ['GET', '/api/sprite', undefined],
    ['GET', '/api/icons?q=firestore', undefined],
    ['GET', '/api/icon-libs', undefined],
    ['GET', '/api/icon-lib?lib=aws4&part=index', undefined],
    ['GET', '/api/templates', undefined],
    ['GET', '/api/starter?type=flow', undefined],
  ] as const)('asks an editor of an older version to reload on %s %s', async (method, path, body) => {
    const res = await api(
      path,
      method === 'POST' ? { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined,
    );
    expect(res.status).toBe(410);
    expect(ErrorSchema.parse(await res.json()).error).toBe(panelTexts().preview.newVersion);
  });

  it('refuses cross-site writes: a simple-request body (415) or another Origin (403)', async () => {
    const body = JSON.stringify({ name: 'csrf', type: 'flow' });
    expect((await api('/api/new', { method: 'POST', headers: { 'content-type': 'text/plain' }, body })).status).toBe(415);
    expect((await api('/api/new', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body })).status).toBe(403);
    expect(existsSync(join(dir, 'csrf.json'))).toBe(false);
  });

  it('answers 421 to a foreign Host (DNS rebinding)', async () => {
    const status = await new Promise<number | undefined>((ok, fail) => {
      const url = new URL('/api/files', live.url);
      request({ host: url.hostname, port: url.port, path: url.pathname, headers: { host: `attacker.example:${url.port}` } }, (res) => {
        res.resume();
        ok(res.statusCode);
      })
        .on('error', fail)
        .end();
    });
    expect(status).toBe(421);
  });

  it('answers 422, not 500, to a source nested too deep', async () => {
    const text = '['.repeat(200_000) + ']'.repeat(200_000);
    const failureOfRun = async (work: () => unknown): Promise<ReturnType<typeof failureOf>> => {
      try {
        await work();
      } catch (err) {
        return failureOf(err);
      }
      throw new Error('work did not fail');
    };
    for (const failure of await Promise.all([
      failureOfRun(() => convertSource({ text, from: 'json', to: 'oak' })),
      failureOfRun(() => drawSource({ file: 'deep.json', text }, dir)),
    ])) {
      expect(failure.status).toBe(422);
      expect(failure.error).toMatch(/anida más de 500 niveles/);
    }
  });

  it('answers 413 to a body with too many values, before validating it', async () => {
    const res = await send('POST', '/api/agent/view', { ids: Array<number>(2_400_000).fill(1) });
    expect(res.status).toBe(413);
  });

  it('answers 413 for a body over 5 MB', async () => {
    const big = JSON.stringify({ file: 'big.json', text: 'x'.repeat(6 * 1024 * 1024) });
    const res = await api('/api/source', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: big });
    expect(res.status).toBe(413);
  });
});

const ChangeEventSchema = z.object({
  files: z.array(z.string()),
  by: z.literal('agent').optional(),
  summary: z.string().optional(),
  client: z.string().optional(),
  entries: z.array(LiveFileSchema),
});
type ChangeEvent = z.infer<typeof ChangeEventSchema>;
const PresenceStateSchema = z.object({
  clientId: z.string(),
  name: z.string(),
  color: z.string(),
  file: z.string().nullable(),
  page: z.string().nullable(),
  selection: z.array(z.string()),
  cursor: z.object({ x: z.number(), y: z.number() }).nullable(),
  at: z.number(),
  agent: z.literal(true).optional(),
});
const PresenceEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('snapshot'), peers: z.array(PresenceStateSchema) }),
  z.object({ type: z.literal('update'), peer: PresenceStateSchema }),
  z.object({ type: z.literal('leave'), clientId: z.string() }),
]);
type PresenceEvent = z.infer<typeof PresenceEventSchema>;

interface OpenEvents {
  response: Response;
  /** Reads the `retry:` reconnect delay the stream announces. */
  retry: () => Promise<number>;
  /** Reads file-change events (unnamed) until one matches. */
  until: (match: (e: ChangeEvent) => boolean) => Promise<ChangeEvent>;
  /** Reads `event: presence` messages until one matches. */
  presence: (match: (e: PresenceEvent) => boolean) => Promise<PresenceEvent>;
  /** Reads `event: gesture` messages until one matches. */
  gesture: (match: (e: GestureMessage) => boolean) => Promise<GestureMessage>;
  close: () => void;
}

/** An open /api/events stream; named events are kept apart from the plain change messages. */
async function openEvents(client?: string): Promise<OpenEvents> {
  const abort = new AbortController();
  const res = await api(`/api/events${client ? `?client=${client}` : ''}`, { signal: abort.signal });
  const reader = res.body?.getReader();
  if (!reader) throw new Error('SSE response without body');
  const decoder = new TextDecoder();
  let buffer = '';
  const next = async <T>(pick: (block: string) => T | undefined): Promise<T> => {
    for (;;) {
      const end = buffer.indexOf('\n\n');
      if (end >= 0) {
        const block = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        const picked = pick(block);
        if (picked !== undefined) return picked;
        continue;
      }
      const chunk = await reader.read();
      if (chunk.done) throw new Error('SSE closed');
      buffer += decoder.decode(chunk.value);
    }
  };
  const read = <T>(name: string | undefined, parse: (data: unknown) => T, match: (e: T) => boolean): Promise<T> =>
    next((block) => {
      const data = /^data: (.+)$/m.exec(block)?.[1];
      if (!data || /^event: (.+)$/m.exec(block)?.[1] !== name) return undefined;
      const event = parse(JSON.parse(data));
      return match(event) ? event : undefined;
    });
  return {
    response: res,
    retry: async () => Number(await next((block) => /^retry: (\d+)$/m.exec(block)?.[1])),
    until: (match) => read(undefined, (d) => ChangeEventSchema.parse(d), match),
    presence: (match) => read('presence', (d) => PresenceEventSchema.parse(d), match),
    gesture: (match) => read('gesture', (d) => RelayedGestureSchema.parse(d), match),
    close: () => abort.abort(),
  };
}

const panelState = async (): Promise<z.infer<typeof PanelStateSchema>> => PanelStateSchema.parse(await (await api('/api/panel')).json());
const report = (r: Partial<PanelReport> & { clientId: string }): Promise<Response> =>
  send('PUT', '/api/panel', { file: null, selection: [], viewport: {}, dirty: false, ...r });

describe('discovery file', () => {
  it('announces the running server', () => {
    expect(readDiscovery(DISCOVERY)).toMatchObject({ url: live.url, dir, pid: process.pid });
  });

  it('is removed on close and skipped when written by a dead process', async () => {
    const file = join(tmpdir(), `oak-live-test-${process.pid}-b.json`);
    const other = await startLive({ dir, port: 0, discovery: file });
    expect(readDiscovery(file)?.url).toBe(other.url);
    await other.close();
    expect(existsSync(file)).toBe(false);
    writeDiscovery(file, { url: 'http://127.0.0.1:1/', dir, pid: 2 ** 22 + 7, startedAt: new Date().toISOString() });
    expect(readDiscovery(file)).toBeUndefined();
    removeDiscovery(file, { url: 'http://127.0.0.1:1/', dir, pid: 2 ** 22 + 7, startedAt: '' });
    expect(existsSync(file)).toBe(false);
  });

  it('is not removed by a server that no longer owns it', () => {
    const file = join(tmpdir(), `oak-live-test-${process.pid}-c.json`);
    writeDiscovery(file, { url: live.url, dir, pid: process.pid, startedAt: '' });
    removeDiscovery(file, { url: 'http://127.0.0.1:9/', dir, pid: process.pid, startedAt: '' });
    expect(readDiscovery(file)?.url).toBe(live.url);
    removeDiscovery(file, { url: live.url, dir, pid: process.pid, startedAt: '' });
    expect(existsSync(file)).toBe(false);
  });
});

describe('/api/panel', () => {
  it('has no panel until a tab reports', async () => {
    const state = await panelState();
    expect(state).toMatchObject({ url: live.url, dir, pid: process.pid, panel: null, panels: 0, elements: [] });
    expect(state.files.map((f) => f.path)).toContain('flow.json');
  });

  it('agent routes without file need an open panel', async () => {
    const res = await send('POST', '/api/agent/edit', { ops: [{ op: 'set', id: 'recv', fields: { label: 'x' } }] });
    expect(res.status).toBe(409);
    expect(ErrorSchema.parse(await res.json()).error).toMatch(/No hay ningún archivo abierto/);
  });

  it('keeps the latest report of the most recently active tab and resolves the selection', async () => {
    expect((await report({ clientId: 'old', file: 'gantt.json' })).status).toBe(200);
    expect((await report({ clientId: 'tab', file: 'flow.json', selection: ['recv', 'edges.0', 'ghost'], viewport: { zoom: 1.5 }, dirty: true })).status).toBe(200);
    const state = await panelState();
    expect(state.panels).toBe(2);
    expect(state.panel).toMatchObject({ clientId: 'tab', file: 'flow.json', viewport: { zoom: 1.5 }, dirty: true });
    expect(state.elements).toEqual([
      { id: 'recv', element: { id: 'recv', label: 'Receive message', sub: 'pull · ≤ 5,000 in flight' } },
      { id: 'edges.0', element: { from: 'start', to: 'recv' } },
      { id: 'ghost', element: null },
    ]);
  });

  it('forgets a tab when its event stream closes', async () => {
    await report({ clientId: 'sse-tab', file: 'er.json' });
    const events = await openEvents('sse-tab');
    expect((await panelState()).panel?.clientId).toBe('sse-tab');
    events.close();
    await expect.poll(async () => (await panelState()).panel?.clientId, { timeout: 5000 }).toBe('tab');
  });

  it('rejects a malformed report', async () => {
    expect((await send('PUT', '/api/panel', { clientId: '', selection: 'a' })).status).toBe(400);
  });
});

describe('POST /api/agent/edit', () => {
  const edit = (body: unknown): Promise<Response> => send('POST', '/api/agent/edit', body);

  it('edits the open file, writes it and tags the SSE event as the agent', async () => {
    await writeFile(join(dir, 'agent.json'), flowText, 'utf8');
    await report({ clientId: 'tab', file: 'agent.json' });
    const events = await openEvents();
    try {
      const res = await edit({ ops: [{ op: 'set', id: 'recv', fields: { label: 'Recibir' } }, { op: 'move', id: 'recv', x: 40, y: 60 }] });
      expect(res.status).toBe(200);
      const out = AgentEditResultSchema.parse(await res.json());
      expect(out).toMatchObject({ file: 'agent.json', changed: true, summary: 'recv: label; mueve recv a 40,60' });
      const event = await events.until((e) => e.by === 'agent');
      expect(event).toMatchObject({ files: ['agent.json'], by: 'agent', summary: out.summary, entries: [{ path: 'agent.json', kind: 'flow' }] });
      const saved = z.object({ nodes: z.array(z.object({ id: z.string(), label: z.string().optional() })), positions: z.record(z.string(), z.unknown()) }).parse(JSON.parse(await readFile(join(dir, 'agent.json'), 'utf8')));
      expect(saved.nodes.find((n) => n.id === 'recv')?.label).toBe('Recibir');
      expect(saved.positions.recv).toEqual({ x: 40, y: 60 });
      expect(existsSync(join(dir, 'agent.json.tmp'))).toBe(false);
    } finally {
      events.close();
    }
  });

  it('runs a command on the boxes of the server render, with the same positions as the core', async () => {
    await writeFile(join(dir, 'agent-align.json'), flowText, 'utf8');
    const doc: unknown = JSON.parse(flowText);
    if (!isObject(doc)) throw new Error('flow example is not an object');
    const ids = ['recv', 'parse', 'valid'];
    const expected = align(doc, ids, 'left', await renderBoxes(doc)).positions;
    const res = await edit({ file: 'agent-align.json', ops: [{ op: 'command', name: 'align', args: { ids, mode: 'left' } }] });
    expect(res.status).toBe(200);
    expect(AgentEditResultSchema.parse(await res.json())).toMatchObject({ changed: true, summary: 'alinea recv, parse, valid a la izquierda' });
    const saved = z.object({ positions: z.record(z.string(), z.unknown()) }).parse(JSON.parse(await readFile(join(dir, 'agent-align.json'), 'utf8')));
    expect(saved.positions).toEqual(expected);
  });

  it('refuses a command with a Spanish reason and leaves the file alone', async () => {
    await writeFile(join(dir, 'agent-refuse.json'), flowText, 'utf8');
    const res = await edit({ file: 'agent-refuse.json', ops: [{ op: 'command', name: 'align', args: { ids: ['recv'], mode: 'left' } }] });
    expect(res.status).toBe(400);
    expect(await readFile(join(dir, 'agent-refuse.json'), 'utf8')).toBe(flowText);
  });

  it('previews what the agent moves as gesture frames, the last one a commit, before it writes', async () => {
    await writeFile(join(dir, 'agent-drag.json'), flowText, 'utf8');
    const tab = await openEvents('drag-tab');
    try {
      await send('POST', '/api/presence', { clientId: 'drag-tab', name: 'Ana', color: '#1864ab', file: 'agent-drag.json', selection: [], cursor: null });
      const ids = ['recv', 'parse', 'valid'];
      const res = await edit({ file: 'agent-drag.json', ops: [{ op: 'command', name: 'align', args: { ids, mode: 'left' } }] });
      expect(res.status).toBe(200);
      const first = await tab.gesture((e) => e.clientId === 'agent');
      expect(first).toMatchObject({ clientId: 'agent', file: 'agent-drag.json', frame: { kind: 'drag', seq: 1 } });
      const last = await tab.gesture((e) => e.frame?.end === 'commit');
      expect(last.frame?.sets[0]?.at).toEqual([['id', 'oak-node', expect.any(String)]]);
    } finally {
      tab.close();
    }
  });

  it('reports no change when the result equals the file', async () => {
    const out = AgentEditResultSchema.parse(await (await edit({ file: 'agent.json', ops: [{ op: 'set', id: 'recv', fields: { label: 'Recibir' } }] })).json());
    expect(out.changed).toBe(false);
  });

  it('edits .oak files and keeps them as .oak', async () => {
    await writeFile(join(dir, 'agent.oak'), SAMPLES.flowOak, 'utf8');
    const res = await edit({ file: 'agent.oak', ops: [{ op: 'add', to: 'nodes', item: { id: 'c', label: 'C' } }, { op: 'add', to: 'edges', item: { from: 'b', to: 'c' } }] });
    expect(res.status).toBe(200);
    const text = await readFile(join(dir, 'agent.oak'), 'utf8');
    expect(text).toMatch(/^flow\b/);
    expect(text).toMatch(/b -> c/);
    expect(loadSource(text, 'oak').errors).toEqual([]);
  });

  it('refuses an invalid result with line info and leaves the file alone', async () => {
    const before = await readFile(join(dir, 'agent.oak'), 'utf8');
    const res = await edit({ file: 'agent.oak', ops: [{ op: 'replace', text: 'flow\n\na "A"\na -> fantasma\n' }] });
    expect(res.status).toBe(422);
    const body = SpecErrorSchema.parse(await res.json());
    expect(body.errors[0]?.line).toBe(4);
    expect(await readFile(join(dir, 'agent.oak'), 'utf8')).toBe(before);
  });

  it.each([
    ['a read-only format', { file: 'import.mmd', ops: [{ op: 'delete', ids: ['A'] }] }, 400, /solo lectura.+convert/],
    ['a path outside the folder', { file: '../fuera.json', ops: [{ op: 'replace', text: '{}' }] }, 403, /fuera/],
    ['an unknown element', { file: 'agent.json', ops: [{ op: 'set', id: 'zz', fields: {} }] }, 400, /op 1 \(set\): No existe el elemento "zz"/],
    ['an unknown op', { file: 'agent.json', ops: [{ op: 'rename' }] }, 400, /.+/],
    ['a JSON file that is not a diagram', { file: 'settings.json', ops: [{ op: 'replace', text: flowText }] }, 403, /no es un diagrama/],
    ['a prototype path', { file: 'agent.json', ops: [{ op: 'set', id: '__proto__', fields: { page: 123 } }] }, 400, /No existe el elemento/],
  ])('rejects %s', async (_label, body, status, message) => {
    const res = await edit(body);
    expect(res.status).toBe(status);
    expect(ErrorSchema.parse(await res.json()).error).toMatch(message);
  });

  it('applies parallel edits of one file one after the other, so none is lost', async () => {
    await writeFile(join(dir, 'race.json'), flowText, 'utf8');
    const results = await Promise.all([
      edit({ file: 'race.json', ops: [{ op: 'set', id: '.', fields: { title: 'T-1' } }] }),
      edit({ file: 'race.json', ops: [{ op: 'set', id: '.', fields: { kicker: 'K-1' } }] }),
      send('PUT', '/api/source', { file: 'race.json', text: flowText, base: flowText }),
    ]);
    expect(results.slice(0, 2).map((r) => r.status)).toEqual([200, 200]);
    expect([200, 409]).toContain(results[2]?.status);
    const saved = z.object({ title: z.string(), kicker: z.string() }).parse(JSON.parse(await readFile(join(dir, 'race.json'), 'utf8')));
    expect(saved).toEqual({ title: 'T-1', kicker: 'K-1' });
  });
});

describe('presence', () => {
  const presence = (over: Record<string, unknown>): Promise<Response> =>
    send('POST', '/api/presence', { name: 'Ana', color: '#1864ab', file: 'flow.json', selection: [], cursor: { x: 12, y: 34 }, ...over });

  it('broadcasts a tab\'s presence as a named event, gives newcomers a snapshot and a leave when the tab closes', async () => {
    const watcher = await openEvents('p-watch');
    const tab = await openEvents('p-tab');
    try {
      expect((await presence({ clientId: 'p-tab', selection: ['recv'] })).status).toBe(200);
      const update = await watcher.presence((e) => e.type === 'update' && e.peer.clientId === 'p-tab');
      expect(update).toMatchObject({ type: 'update', peer: { name: 'Ana', file: 'flow.json', page: null, selection: ['recv'], cursor: { x: 12, y: 34 } } });
      const late = await openEvents('p-late');
      try {
        const snap = await late.presence((e) => e.type === 'snapshot');
        expect(snap.type === 'snapshot' && snap.peers.map((p) => p.clientId)).toContain('p-tab');
      } finally {
        late.close();
      }
      tab.close();
      expect(await watcher.presence((e) => e.type === 'leave' && e.clientId === 'p-tab')).toEqual({ type: 'leave', clientId: 'p-tab' });
    } finally {
      tab.close();
      watcher.close();
    }
  });

  it.each([
    ['a long name', { clientId: 'x', name: 'n'.repeat(41) }],
    ['the agent id', { clientId: 'agent' }],
    ['a huge selection', { clientId: 'x', selection: Array.from({ length: 201 }, (_, i) => `n${i}`) }],
  ])('rejects %s', async (_label, over) => {
    expect((await presence(over)).status).toBe(400);
  });

  const frame = (seq: number, over: Partial<GestureFrame> = {}): GestureFrame => ({
    seq,
    page: null,
    kind: 'drag',
    sets: [{ attr: 'transform', value: 'translate(5 6)', add: false, at: [['id', 'oak-node', 'recv']] }],
    shapes: [],
    ...over,
  });

  it('relays a gesture only to the other tabs on the same file, never back to its author', async () => {
    const same = await openEvents('g-same');
    const other = await openEvents('g-other');
    const author = await openEvents('g-author');
    try {
      expect((await presence({ clientId: 'g-same' })).status).toBe(200);
      expect((await presence({ clientId: 'g-other', file: 'other.json' })).status).toBe(200);
      expect((await presence({ clientId: 'g-author' })).status).toBe(200);
      await same.presence((e) => e.type === 'update' && e.peer.clientId === 'g-author');
      expect((await send('POST', '/api/gesture', { clientId: 'g-author', file: 'other.json', frame: frame(1) })).status).toBe(200);
      expect((await send('POST', '/api/gesture', { clientId: 'g-author', file: 'flow.json', frame: frame(2) })).status).toBe(200);
      expect((await send('POST', '/api/gesture', { clientId: 'g-same', file: 'flow.json', frame: frame(3) })).status).toBe(200);
      expect(await same.gesture(() => true)).toEqual({ clientId: 'g-author', file: 'flow.json', frame: frame(2) });
      expect(await other.gesture(() => true)).toMatchObject({ file: 'other.json', frame: { seq: 1 } });
      expect(await author.gesture(() => true)).toMatchObject({ clientId: 'g-same', frame: { seq: 3 } });
    } finally {
      for (const s of [same, other, author]) s.close();
    }
  });

  it.each([
    ['a frame over the size budget', frame(1, { shapes: Array.from({ length: 40 }, () => ({ tag: 'path' as const, attrs: { d: 'M0 0'.repeat(800) } })) })],
    ['too many targets', frame(1, { sets: [{ attr: 'transform', value: 't', add: true, at: Array.from({ length: 601 }, (_, i): ['id', string, string] => ['id', '', `n${i}`]) }] })],
    ['an attribute outside the list', { ...frame(1), sets: [{ attr: 'onclick', value: 'x', add: false, at: [] }] }],
    ['a script class on a shape', frame(1, { shapes: [{ tag: 'rect', attrs: { class: '"><script>' } }] })],
  ])('refuses a gesture with %s', async (_label, bad) => {
    expect(JSON.stringify(bad).length > MAX_GESTURE_CHARS || _label !== 'a frame over the size budget').toBe(true);
    expect((await send('POST', '/api/gesture', { clientId: 'g-bad', file: 'flow.json', frame: bad })).status).toBe(400);
  });

  it('shows the agent on the file it edits, with the elements its ops touched', async () => {
    await writeFile(join(dir, 'agent-presence.json'), flowText, 'utf8');
    const events = await openEvents();
    try {
      const res = await send('POST', '/api/agent/edit', {
        file: 'agent-presence.json',
        ops: [
          { op: 'command', name: 'style', args: { ids: ['recv'], fill: '#ffffff' } },
          { op: 'command', name: 'style', args: { ids: ['start'], fill: '#ffffff' } },
        ],
      });
      expect(res.status).toBe(200);
      const event = await events.presence((e) => e.type === 'update' && e.peer.clientId === 'agent');
      expect(event).toMatchObject({ type: 'update', peer: { name: 'Agente', agent: true, file: 'agent-presence.json', page: null, selection: ['recv', 'start'] } });
      expect(event.type === 'update' && event.peer.cursor).toMatchObject({ x: expect.any(Number), y: expect.any(Number) });
    } finally {
      events.close();
    }
  });
});

describe('POST /api/agent/edit with raw ops', () => {
  it('shows the agent on the elements a raw set and a raw add touched', async () => {
    await writeFile(join(dir, 'agent-raw.json'), flowText, 'utf8');
    const events = await openEvents();
    try {
      const res = await send('POST', '/api/agent/edit', {
        file: 'agent-raw.json',
        ops: [
          { op: 'set', id: 'recv', fields: { label: 'Recibe' } },
          { op: 'add', to: 'nodes', item: { id: 'extra', label: 'Extra' } },
        ],
      });
      expect(res.status).toBe(200);
      expect(AgentEditResultSchema.parse(await res.json()).summary).toBe('recv: label; +extra en nodes');
      const event = await events.presence((e) => e.type === 'update' && e.peer.clientId === 'agent');
      expect(event).toMatchObject({ type: 'update', peer: { agent: true, file: 'agent-raw.json', selection: ['recv', 'extra'] } });
    } finally {
      events.close();
    }
  });
});

describe('POST /api/agent/screenshot', () => {
  const shot = async (body: unknown): Promise<{ info: z.infer<typeof AgentShotInfoSchema>; png: Buffer }> => {
    const res = await send('POST', '/api/agent/screenshot', body);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    const info = AgentShotInfoSchema.parse(JSON.parse(decodeURIComponent(res.headers.get('x-oak-shot') ?? '')));
    return { info, png: Buffer.from(await res.arrayBuffer()) };
  };

  it('draws the open file with the selection, and crops to it with selectionOnly', async () => {
    await report({ clientId: 'tab', file: 'agent.json', selection: ['recv'] });
    const full = await shot({});
    expect(full.png.subarray(0, 4).toString('hex')).toBe('89504e47');
    expect(full.info).toMatchObject({ file: 'agent.json', selection: ['recv'] });
    const crop = await shot({ selectionOnly: true });
    expect(crop.info.width).toBeLessThan(full.info.width);
    expect(crop.info.height).toBeLessThan(full.info.height);
  }, 60_000);

  it('needs a selection for selectionOnly on another file', async () => {
    const res = await send('POST', '/api/agent/screenshot', { file: 'er.json', selectionOnly: true });
    expect(res.status).toBe(409);
  });
});
