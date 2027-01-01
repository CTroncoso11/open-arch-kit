import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { CallToolResultSchema, type CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { guideAnswer, guideText } from './guide.js';
import { MINI_REPO, MINI_REPO_WEB, REPO, SAMPLES, buildDist, exampleText, makeWorkspace, removeWorkspace } from './integration-helpers.js';
import { loadSource } from './source.js';
import { TEMPLATES } from './templates.js';

const buildError = await buildDist();
if (buildError) console.warn(`mcp.test skipped: ${buildError}`);

/** With OAK_TOOLS=all; the short list is in mcp/server.test.ts. */
const TOOLS = [
  'command_help',
  'guide', 'diagram_lint', 'diagram_autofix', 'list_icons', 'find_icons_for', 'list_tech', 'list_shapes', 'list_starter_templates', 'get_starter_template', 'validate', 'render_diagram', 'convert',
  'discover_architecture', 'drift_report', 'discover_database', 'diagram_create', 'diagram_open', 'diagram_save', 'live_preview', 'canvas_state', 'canvas_screenshot', 'canvas_edit',
  'add_node', 'set_text', 'set_fields', 'diagram_settings', 'lock', 'connect', 'move', 'nudge', 'resize', 'rotate', 'style', 'style_rule', 'motion_define', 'packet_define', 'table_edit', 'chart_edit', 'gantt_edit', 'animation_edit', 'scenario_edit', 'tap_edit', 'ready_apply', 'dataset_edit', 'body_edit', 'endpoint_edit', 'trace_edit', 'heat_set', 'order', 'delete', 'align', 'distribute', 'auto_arrange', 'reparent', 'group', 'rename', 'duplicate', 'paste', 'reverse_edge', 'reconnect_edge', 'edge_route', 'relation_key', 'part_add', 'part_delete', 'part_duplicate', 'part_rename', 'part_key', 'page_add', 'page_rename', 'page_move', 'page_delete', 'replace',
  'fit_view', 'explain_element', 'list_comments', 'start_thread', 'reply_comment', 'resolve_thread',
];

const GRAPH = JSON.stringify(
  {
    type: 'architecture',
    nodes: [{ id: 'user', title: 'Usuario', tech: 'user' }],
    zones: [{ id: 'gcp', title: 'GCP', kind: 'gcp', nodes: [{ id: 'api', title: 'Core API', tech: 'gcp.cloudrun', source: 'src/api' }] }],
    edges: [{ from: 'user', to: 'api', label: 'HTTPS' }],
  },
  null,
  2,
);

const EXCALIDRAW = JSON.stringify({
  type: 'excalidraw',
  version: 2,
  elements: [
    { id: 'r1', type: 'rectangle', x: 0, y: 0, width: 120, height: 60, boundElements: [{ id: 't1', type: 'text' }, { id: 'ar', type: 'arrow' }] },
    { id: 't1', type: 'text', x: 10, y: 20, width: 80, height: 20, text: 'Inicio', containerId: 'r1' },
    { id: 'r2', type: 'rectangle', x: 300, y: 0, width: 120, height: 60, boundElements: [{ id: 't2', type: 'text' }, { id: 'ar', type: 'arrow' }] },
    { id: 't2', type: 'text', x: 310, y: 20, width: 80, height: 20, text: 'Fin', containerId: 'r2' },
    { id: 'ar', type: 'arrow', x: 120, y: 30, width: 180, height: 0, points: [[0, 0], [180, 0]], startBinding: { elementId: 'r1' }, endBinding: { elementId: 'r2' }, endArrowhead: 'arrow' },
  ],
});

const TALK = JSON.stringify({
  type: 'flow',
  nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }],
  edges: [{ from: 'a', to: 'b' }],
  comments: [
    { id: 'viejo', x: 10, y: 10, text: 'Ya está', resolved: true },
    { id: 'duda', x: 0, y: 0, on: 'a', by: 'Ana', at: '2026-12-14T10:00:00Z', text: '¿Esto va en Cloud Run?' },
  ],
});
const BOOK = JSON.stringify({ type: 'pages', pages: [{ id: 'p1', name: 'Uno', diagram: JSON.parse(TALK) }] });

let dir = '';
let client: Client | undefined;
const DISCOVERY = join(tmpdir(), `oak-mcp-test-${process.pid}.json`);

/** The MCP server process environment, with the panel discovery file isolated from a real panel. */
function serverEnv(more: Record<string, string> = {}): Record<string, string> {
  const env = Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined));
  return { ...env, OPEN_ARCH_KIT_LIVE_FILE: DISCOVERY, ...more };
}

async function startClient(more?: Record<string, string>): Promise<Client> {
  const c = new Client({ name: 'open-arch-kit-tests', version: '0.0.0' });
  await c.connect(new StdioClientTransport({ command: process.execPath, args: [join(REPO, 'dist', 'mcp.js')], cwd: dir, stderr: 'ignore', env: serverEnv(more) }));
  return c;
}

function connected(): Client {
  if (!client) throw new Error('MCP client not connected');
  return client;
}

async function call(name: string, args: Record<string, unknown> = {}): Promise<CallToolResult> {
  return CallToolResultSchema.parse(await connected().callTool({ name, arguments: args }, CallToolResultSchema, { timeout: 60_000 }));
}

function textOf(result: CallToolResult): string {
  return result.content.flatMap((c) => (c.type === 'text' ? [c.text] : [])).join('\n');
}

const DataSchema = z.record(z.string(), z.unknown());

/** The data of an answer: the same object in structuredContent and, as text, in the first content. */
function dataOf(result: CallToolResult): Record<string, unknown> {
  const [first] = result.content;
  const data = DataSchema.parse(JSON.parse(first?.type === 'text' ? first.text : ''));
  expect(result.structuredContent).toEqual(data);
  return data;
}

const ErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string().optional(),
    problems: z.array(z.object({ line: z.number().optional(), col: z.number().optional(), path: z.string().optional(), message: z.string() })).optional(),
    moreProblems: z.number().optional(),
    fixes: z.array(z.string()).optional(),
  }),
});

const errorOf = (result: CallToolResult): z.infer<typeof ErrorSchema>['error'] => ErrorSchema.parse(dataOf(result)).error;

const textField = (data: Record<string, unknown>): string => z.string().parse(data.text);

async function okData(name: string, args: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const result = await call(name, args);
  expect(result.isError ?? false, textOf(result)).toBe(false);
  return dataOf(result);
}

beforeAll(async () => {
  const flow = await exampleText('flow');
  dir = await makeWorkspace(['flow'], { 'mini.oak': SAMPLES.flowOak, 'lossy.mmd': SAMPLES.lossyMmd, 'canvas/flow.json': flow, 'canvas/mini.oak': SAMPLES.flowOak, 'canvas/old.mmd': SAMPLES.flowMmd, 'canvas/talk.json': TALK, 'canvas/book.json': BOOK, 'canvas/graph.json': GRAPH, 'files/graph.json': GRAPH, ...MINI_REPO });
  if (buildError) return;
  client = await startClient({ OAK_TOOLS: 'all' });
});

afterAll(async () => {
  await client?.close();
  await removeWorkspace(dir);
});

describe.skipIf(buildError !== undefined)('open-arch-kit MCP server', () => {
  it('lists every tool', async () => {
    const { tools } = await connected().listTools();
    expect(tools.map((t) => t.name)).toEqual(expect.arrayContaining(TOOLS));
    const dbTool = tools.find((tool) => tool.name === 'discover_database');
    expect(Object.keys(dbTool?.inputSchema.properties ?? {})).toEqual(expect.arrayContaining(['urlEnv', 'sqlitePath', 'dialect', 'schemas', 'tables', 'outPath']));
    expect(Object.keys(dbTool?.inputSchema.properties ?? {})).not.toContain('url');
    expect(dbTool?.description).toContain('password');
    expect(dbTool?.description).toContain('environment variable');
    expect(dbTool?.description).toContain('metadata');
  });

  it('lists the prompts and the resources, and fills a prompt', async () => {
    expect(connected().getServerVersion()?.name).toBe('open-arch-kit');
    expect((await connected().listPrompts()).prompts.map((p) => p.name)).toEqual(['flowchart_from_description', 'architecture_from_codebase']);
    const uris = (await connected().listResources()).resources.map((r) => r.uri);
    expect(uris).toEqual(expect.arrayContaining(['open-arch-kit://docs/guide', 'open-arch-kit://docs/dsl', 'open-arch-kit://templates', 'open-arch-kit://templates/flujo-git']));
    const prompt = await connected().getPrompt({ name: 'architecture_from_codebase', arguments: { dir: '/repo' } });
    expect(prompt.messages[0]?.content).toMatchObject({ type: 'text', text: expect.stringContaining('discover_architecture with dir "/repo" and outPath "/repo/docs/architecture.oak"') });
    const flow = await connected().getPrompt({ name: 'flowchart_from_description', arguments: { description: 'Pedir vacaciones' } });
    expect(flow.messages[0]?.content).toMatchObject({ text: expect.stringContaining('Pedir vacaciones') });
  });

  it('reads the guide, the template list and one template as resources', async () => {
    const guide = await connected().readResource({ uri: 'open-arch-kit://docs/dsl' });
    expect(guide.contents[0]).toMatchObject({ mimeType: 'text/markdown', text: guideText('dsl') });
    const list = await connected().readResource({ uri: 'open-arch-kit://templates' });
    const first = list.contents[0];
    const entries = z.array(z.object({ id: z.string(), type: z.string(), uri: z.string() })).parse(JSON.parse(first && 'text' in first ? first.text : '[]'));
    expect(entries).toHaveLength(TEMPLATES.length);
    const one = await connected().readResource({ uri: 'open-arch-kit://templates/flujo-git' });
    expect(one.contents[0]).toMatchObject({ text: expect.stringMatching(/^gitgraph\n/) });
  });

  describe('guide', () => {
    it('returns the core of the JSON guide and its index by default, far shorter than the whole', async () => {
      const data = await okData('guide');
      expect(data).toEqual(guideAnswer('json'));
      expect(textField(data).length).toBeLessThan(guideText('json').length / 2);
    });

    it('returns one chapter of the .oak language', async () => {
      expect(await okData('guide', { topic: 'dsl', chapter: 'flow' })).toEqual(guideAnswer('dsl', 'flow'));
      expect((await okData('guide', { topic: 'dsl' })).chapters).toContainEqual(expect.objectContaining({ id: 'flow' }));
    });
  });

  describe('validate', () => {
    it('accepts an inline spec', async () => {
      const spec = { type: 'flow', title: 'Inline', nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ from: 'a', to: 'b' }] };
      expect(await okData('validate', { spec })).toEqual({ valid: true, type: 'flow', title: 'Inline' });
    });

    it('accepts .oak text', async () => {
      expect(await okData('validate', { text: SAMPLES.flowOak })).toEqual({ valid: true, type: 'flow', title: 'Mini' });
    });

    it('accepts Mermaid text and lists the losses', async () => {
      const data = await okData('validate', { text: SAMPLES.lossyMmd });
      expect(data).toMatchObject({ valid: true, type: 'flow' });
      expect(data.lost).toEqual(expect.arrayContaining([expect.any(String)]));
    });

    it('accepts a file path', async () => {
      expect(await okData('validate', { path: join(dir, 'flow.json') })).toMatchObject({ valid: true, type: 'flow', title: 'Ingest: from message to price table' });
    });

    it.each([
      ['a .oak syntax error', { text: SAMPLES.brokenOak }, { line: 2, col: 5 }],
      ['a schema error in JSON text', { text: SAMPLES.invalidSchemaJson }, { line: 3, col: expect.any(Number) }],
    ])('returns isError with the line for %s', async (_label, args, place) => {
      const result = await call('validate', { ...args });
      expect(result.isError).toBe(true);
      expect(errorOf(result).problems?.[0]).toMatchObject(place);
    });

    it('rejects an edge to a missing node', async () => {
      const result = await call('validate', { text: SAMPLES.danglingOak });
      expect(result.isError).toBe(true);
      expect(errorOf(result).problems?.[0]).toMatchObject({ line: 4, col: expect.any(Number) });
    });

    it('returns isError for a missing file', async () => {
      const result = await call('validate', { path: join(dir, 'missing.json') });
      expect(result.isError).toBe(true);
    });

    it('returns isError when no source is given', async () => {
      const result = await call('validate', { kind: 'diagram' });
      expect(result.isError).toBe(true);
      expect(errorOf(result).message).toContain('Pass spec');
    });
  });

  describe('render_diagram', () => {
    it('writes only SVG without a preview', async () => {
      const outDir = join(dir, 'svg-only');
      const result = await call('render_diagram', { path: join(dir, 'mini.oak'), outDir, formats: ['svg'], preview: false });
      expect(result.isError ?? false, textOf(result)).toBe(false);
      expect(result.content.some((c) => c.type === 'image')).toBe(false);
      expect(dataOf(result)).toEqual({ type: 'flow', width: expect.any(Number), height: expect.any(Number), files: { svg: expect.stringMatching(/mini\.svg$/) } });
      expect(await readdir(outDir)).toEqual(['mini.svg']);
    });

    it('attaches a PNG image with preview', async () => {
      const outDir = join(dir, 'preview');
      const result = await call('render_diagram', { text: SAMPLES.flowMmd, outDir, name: 'vista', preview: true });
      expect(result.isError ?? false, textOf(result)).toBe(false);
      const image = result.content.find((c) => c.type === 'image');
      expect(image).toMatchObject({ type: 'image', mimeType: 'image/png' });
      if (image?.type !== 'image') throw new Error('no image content');
      expect(Buffer.from(image.data, 'base64').subarray(0, 4).toString('hex')).toBe('89504e47');
      expect(existsSync(join(outDir, 'vista.png'))).toBe(true);
      expect(existsSync(join(outDir, 'vista.svg'))).toBe(true);
    });

    it('returns isError for an invalid spec', async () => {
      const result = await call('render_diagram', { spec: { type: 'flow', nodes: 'x' }, outDir: join(dir, 'bad'), preview: false });
      expect(result.isError).toBe(true);
      expect(existsSync(join(dir, 'bad'))).toBe(false);
    });
  });

  describe('convert', () => {
    it.each([
      ['mermaid', 'flow.mmd', /^flowchart \w+$/m],
      ['oak', 'flow.oak', /^flow\b/],
      ['json', 'flow.out.json', /^\{\n {2}"type": "flow"/],
    ])('converts to %s and saves to outPath', async (to, file, pattern) => {
      const outPath = join(dir, file);
      const data = await okData('convert', { path: join(dir, 'flow.json'), to, outPath });
      expect(data).toMatchObject({ format: to, file: outPath });
      const saved = await readFile(outPath, 'utf8');
      expect(saved).toMatch(pattern);
      expect(textField(data)).toBe(saved);
    });

    it('converts Mermaid text to .oak and lists the losses', async () => {
      const data = await okData('convert', { text: SAMPLES.lossyMmd, to: 'oak' });
      expect(loadSource(textField(data), 'oak').errors).toEqual([]);
      expect(data.lost).toEqual(expect.arrayContaining([expect.any(String)]));
    });

    it('returns isError for broken input', async () => {
      const result = await call('convert', { text: SAMPLES.brokenOak, to: 'json' });
      expect(result.isError).toBe(true);
      expect(errorOf(result).problems?.[0]).toMatchObject({ line: 2, col: 5 });
    });
  });

  describe('discover_architecture and drift_report', () => {
    it('maps a repository, saves .oak and attaches a picture', async () => {
      const outPath = join(dir, 'map.oak');
      const result = await call('discover_architecture', { dir: join(dir, 'repo'), outPath });
      expect(result.isError ?? false, textOf(result)).toBe(false);
      expect(dataOf(result)).toMatchObject({ file: outPath });
      expect(result.content.some((c) => c.type === 'image')).toBe(true);
      const oak = await readFile(outPath, 'utf8');
      expect(textField(dataOf(result))).toBe(oak);
      expect(loadSource(oak, 'oak').errors).toEqual([]);
      expect(oak).toMatch(/source: "?src\/api"?/);
    });

    it('reports a module added after the map, then updates the diagram', async () => {
      const diagram = join(dir, 'drift.json');
      await okData('discover_architecture', { dir: join(dir, 'repo'), outPath: diagram, preview: false });
      await mkdir(dirname(join(dir, MINI_REPO_WEB.path)), { recursive: true });
      await writeFile(join(dir, MINI_REPO_WEB.path), MINI_REPO_WEB.text, 'utf8');
      const missing = [expect.objectContaining({ source: 'src/web' })];
      expect(await okData('drift_report', { dir: join(dir, 'repo'), diagram })).toMatchObject({ file: diagram, clean: false, missing });
      expect(await okData('drift_report', { dir: join(dir, 'repo'), diagram, write: true })).toMatchObject({ file: diagram, updated: diagram });
      expect(await readFile(diagram, 'utf8')).toContain('"source": "src/web"');
    });

    it('returns isError for a diagram that is not architecture', async () => {
      const result = await call('drift_report', { dir: join(dir, 'repo'), diagram: join(dir, 'flow.json') });
      expect(result.isError).toBe(true);
    });
  });

  describe('discover_database', () => {
    it('reads a temp SQLite database, writes the ER JSON to outPath and lists summary and warnings', async () => {
      const dbPath = join(dir, 'mcp-tienda.db');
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
          CREATE TABLE productos (id INTEGER PRIMARY KEY, nombre TEXT NOT NULL);
          CREATE TABLE cliente_productos (
            cliente_id INTEGER NOT NULL,
            producto_id INTEGER NOT NULL,
            PRIMARY KEY (cliente_id, producto_id),
            FOREIGN KEY (cliente_id) REFERENCES clientes (id),
            FOREIGN KEY (producto_id) REFERENCES productos (id)
          );
        `);
      } finally {
        db.close();
      }
      const outPath = join(dir, 'mcp-tienda-er.json');
      const data = await okData('discover_database', { sqlitePath: dbPath, outPath });
      expect(data).toMatchObject({ file: outPath, dialect: 'sqlite', tables: 3, relations: 2 });
      expect(data.warnings).toContainEqual({ message: expect.stringMatching(/fold|join table/i) });
      const saved = z.object({
        type: z.literal('er'),
        title: z.string(),
        entities: z.array(z.object({ id: z.string() })),
        relations: z.array(z.object({ from: z.string(), to: z.string() })),
      }).parse(JSON.parse(await readFile(outPath, 'utf8')));
      expect(saved.title).toBe('mcp-tienda · data');
      expect(saved.entities.map((entity) => entity.id)).toEqual(['clientes', 'pedidos', 'productos']);
      expect(saved.relations).toHaveLength(2);
      expect(textField(data)).toContain('"type": "er"');
    });

    it('returns the diagram as .oak without outPath and fails clearly for a missing source', async () => {
      const data = await okData('discover_database', { sqlitePath: join(dir, 'mcp-tienda.db') });
      expect(data).not.toHaveProperty('file');
      expect(textField(data)).toMatch(/^er\n[\s\S]*^entity clientes/m);
      const missing = await call('discover_database', {});
      expect(missing.isError).toBe(true);
      expect(errorOf(missing).message).toContain('The connection URL or the SQLite path is missing');
    });
  });

  describe('catalogs', () => {
    const Named = z.object({ id: z.string(), label: z.string(), family: z.string(), scope: z.string() });
    const shapesOf = async (args: Record<string, unknown> = {}) => z.array(Named).parse((await okData('list_shapes', args)).shapes);
    const Keyed = z.object({ key: z.string(), title: z.string(), stereotype: z.string(), icon: z.string() });
    const Categories = z.array(z.object({ name: z.string(), tech: z.array(Keyed) }));

    it('finds cloud icons by query', async () => {
      expect((await okData('list_icons', { query: 'firestore' })).logos).toContainEqual(expect.objectContaining({ slug: 'cloud:gcp-firestore' }));
    });

    it('lists local icons without a query', async () => {
      const data = await okData('list_icons');
      expect(z.array(z.string()).parse(data.local).length).toBeGreaterThan(0);
    });

    it('filters the tech catalog', async () => {
      const categories = Categories.parse((await okData('list_tech', { filter: 'gcp' })).categories);
      const rows = categories.flatMap(({ name, tech }) => tech.map((t) => ({ name, ...t })));
      expect(rows.map((r) => r.key)).toContain('gcp.firestore');
      for (const row of rows) expect(Object.values(row).join(' ').toLowerCase()).toContain('gcp');
    });

    it('says when the tech filter matches nothing', async () => {
      expect(await okData('list_tech', { filter: 'zzz-no-existe' })).toEqual({ categories: [] });
    });

    it('lists the shape catalog filtered by type and text', async () => {
      expect((await shapesOf()).length).toBeGreaterThan(40);
      expect(await shapesOf({ type: 'flow', filter: 'decision' })).toContainEqual({ id: 'flow-decision', label: 'Decision', family: 'flowchart', scope: 'flow' });
      const boundary = { id: 'c4-boundary', label: 'Boundary', family: 'c4', scope: 'architecture' };
      expect(await shapesOf({ filter: 'limit' })).toContainEqual(boundary);
      expect(await shapesOf({ filter: 'LÍMITE' })).toContainEqual(boundary);
      expect(await okData('list_shapes', { filter: 'zzz-no-existe' })).toEqual({ shapes: [] });
    });

    it('find_icons_for maps a Spanish concept to icons, tech keys and logos', async () => {
      const data = await okData('find_icons_for', { concept: 'cola de mensajes' });
      expect(z.array(z.string()).parse(data.icons).slice(0, 3)).toEqual(['queue', 'pubsub', 'stream']);
      expect(data.tech).toContainEqual(expect.objectContaining({ key: 'gcp.pubsub' }));
      expect(data.logos).toContainEqual(expect.objectContaining({ slug: 'si:rabbitmq' }));
      expect((await okData('find_icons_for', { concept: 'pago' })).icons).toContain('payment');
    });

    const Listed = z.array(z.object({ id: z.string(), type: z.string(), title: z.string(), description: z.string() }));

    it('lists the starter templates, filtered by type', async () => {
      expect(Listed.parse((await okData('list_starter_templates')).templates).map((t) => t.id)).toEqual(TEMPLATES.map((t) => t.id));
      const arch = Listed.parse((await okData('list_starter_templates', { type: 'architecture' })).templates);
      expect(arch).toHaveLength(3);
      expect(arch).toContainEqual(expect.objectContaining({ id: 'c4-contexto', type: 'architecture' }));
    });

    it('get_starter_template returns .oak or JSON text and names the templates for an unknown id', async () => {
      const oak = await okData('get_starter_template', { id: 'login-oauth' });
      expect(oak).toMatchObject({ id: 'login-oauth', type: 'sequence', format: 'oak' });
      expect(textField(oak)).toMatch(/^sequence\b/);
      const json = await okData('get_starter_template', { id: 'login-oauth', format: 'json' });
      expect(json.format).toBe('json');
      expect(JSON.parse(textField(json))).toMatchObject({ type: 'sequence' });
      const bad = await call('get_starter_template', { id: 'nada' });
      expect(bad.isError).toBe(true);
      expect(errorOf(bad).message).toContain('Templates: proceso-aprobacion,');
    });
  });

  describe('file mode', () => {
    const files = (): string => join(dir, 'files');

    it('diagram_create writes a template as .oak, validated, and refuses to overwrite', async () => {
      const data = await okData('diagram_create', { dir: files(), template: 'proceso-aprobacion' });
      const path = join(files(), 'proceso-aprobacion.oak');
      expect(data).toMatchObject({ file: path, type: 'flow', title: expect.any(String) });
      expect(textField(data)).toBe(await readFile(path, 'utf8'));
      expect(loadSource(await readFile(path, 'utf8'), 'oak').errors).toEqual([]);
      const again = await call('diagram_create', { dir: files(), template: 'proceso-aprobacion' });
      expect(again.isError).toBe(true);
      expect(errorOf(again).message).toContain('already exists');
    });

    it('diagram_create makes a JSON file from a type with a title', async () => {
      await okData('diagram_create', { dir: files(), type: 'state', title: 'Pedido', name: 'pedido', format: 'json' });
      expect(JSON.parse(await readFile(join(files(), 'pedido.json'), 'utf8'))).toMatchObject({ type: 'state', title: 'Pedido' });
    });

    it('diagram_open returns the validation, the .oak text and the JSON spec', async () => {
      const data = await okData('diagram_open', { path: join(files(), 'graph.json') });
      expect(data).toMatchObject({ valid: true, type: 'architecture', format: 'json', editable: true, json: { type: 'architecture' } });
      expect(textField(data)).toMatch(/^architecture\b/);
      const broken = join(files(), 'roto.oak');
      await writeFile(broken, SAMPLES.brokenOak, 'utf8');
      expect(await okData('diagram_open', { path: broken })).toMatchObject({ file: broken, valid: false, problems: [{ line: 2, col: 5 }], text: SAMPLES.brokenOak });
    });

    describe('order', () => {
      const STACK = 'flow\ntitle "Capas"\n\na "A"\nb "B"\nc "C"\n\na -> b\nb -> c\n\nshape bg rect "Fondo" [width: 40, height: 40] @ 0,0\n';
      const JSON_STACK = JSON.stringify({
        type: 'flow',
        nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }, { id: 'c', label: 'C' }],
        edges: [{ from: 'a', to: 'b' }],
        shapes: [{ id: 'bg', kind: 'rect', x: 0, y: 0, width: 40, height: 40 }],
      });
      const zOfIds = async (path: string): Promise<Record<string, number | undefined>> => {
        const spec = z.object({ nodes: z.array(z.object({ id: z.string(), z: z.number().optional() })), shapes: z.array(z.object({ id: z.string(), z: z.number().optional() })) }).parse(
          (await okData('diagram_open', { path })).json,
        );
        return Object.fromEntries([...spec.nodes, ...spec.shapes].map((e) => [e.id, e.z]));
      };
      const fresh = async (name: string, text: string): Promise<string> => {
        const path = join(files(), name);
        await writeFile(path, text, 'utf8');
        return path;
      };

      for (const [ext, text] of [['json', JSON_STACK], ['oak', STACK]] as const) {
        it(`brings to front and sends to back on a .${ext} file`, async () => {
          const path = await fresh(`capas-${ext}.${ext}`, text);
          expect(await okData('order', { path, ids: ['a'], to: 'front' })).toMatchObject({ file: path, changed: true, done: [{ command: 'order', ids: ['a'] }], detail: 'Order from back to front: b, c, bg, a.' });
          expect(await zOfIds(path)).toMatchObject({ a: 1 });
          expect(await okData('order', { path, ids: ['c'], to: 'back' })).toMatchObject({ detail: 'Order from back to front: c, b, bg, a.' });
          expect((await zOfIds(path)).c).toBe(-1);
          expect(await okData('order', { path, ids: ['a'], to: 'backward' })).toMatchObject({ detail: 'Order from back to front: c, b, a, bg.' });
          expect(await okData('order', { path, ids: ['b'], to: 'forward' })).toMatchObject({ changed: true, done: [{ command: 'order', ids: expect.arrayContaining(['b']) }], detail: 'Order from back to front: c, a, b, bg.' });
        });
      }

      it('keeps the relative order of several ids sent to the front', async () => {
        const path = await fresh('capas-multi.json', JSON_STACK);
        const data = await okData('order', { path, ids: ['b', 'a'], to: 'front' });
        expect(data).toMatchObject({ changed: true, done: [{ command: 'order', ids: expect.arrayContaining(['a', 'b']) }], detail: 'Order from back to front: c, bg, a, b.' });
      });

      it('writes nothing when the elements are already there and removes z that returns to 0', async () => {
        const path = await fresh('capas-noop.json', JSON_STACK);
        const before = await readFile(path, 'utf8');
        expect(await okData('order', { path, ids: ['bg'], to: 'front' })).toMatchObject({ file: path, changed: false, reason: expect.stringMatching(/bg is already/) });
        expect(await readFile(path, 'utf8')).toBe(before);
        await okData('order', { path, ids: ['a'], to: 'front' });
        await okData('order', { path, ids: ['b'], to: 'front' });
        await okData('style', { path, ids: ['a', 'b'], z: null });
        expect(await zOfIds(path)).toEqual({ a: undefined, b: undefined, c: undefined, bg: undefined });
      });

      it('style_rule gives a style to one page or to the whole file, and style uses it', async () => {
        const page = (id: string): object => ({ id, name: id, diagram: { type: 'flow', nodes: [{ id: 'a', label: 'A' }], edges: [] } });
        const path = await fresh('estilos.json', JSON.stringify({ type: 'pages', pages: [page('uno'), page('dos')] }));
        await okData('style_rule', { path, page: 'dos', action: 'set_style', name: '.critico', look: { opacity: 0.5 } });
        await okData('style_rule', { path, action: 'set_color', name: 'marca', value: '#c33c00', level: 'file' });
        await okData('style', { path, page: 'dos', ids: ['a'], class: 'critico', fill: 'marca' });
        expect(JSON.parse(await readFile(path, 'utf8'))).toMatchObject({
          format: 2,
          colors: { marca: '#c33c00' },
          pages: [page('uno'), { diagram: { styles: { '.critico': { order: 1, opacity: 0.5 } }, nodes: [{ class: 'critico', fill: 'marca' }] } }],
        });
        const removed = await call('style_rule', { path, page: 'dos', action: 'remove_style', name: '.critico' });
        expect(textOf(removed)).toMatch(/in use[^"]*dos: a\b/);
      });

      it('rejects forward or backward with several ids, unknown ids and elements that do not stack', async () => {
        const path = await fresh('capas-errors.json', JSON_STACK);
        const several = await call('order', { path, ids: ['a', 'b'], to: 'forward' });
        expect(several.isError).toBe(true);
        expect(errorOf(several).message).toMatch(/exactly one id/);
        const unknown = await call('order', { path, ids: ['fantasma'], to: 'front' });
        expect(unknown.isError).toBe(true);
        expect(errorOf(unknown).message).toContain('there is no element "fantasma"');
        const edge = await call('order', { path, ids: ['edges.0'], to: 'front' });
        expect(edge.isError).toBe(true);
      });
    });

    it('diagram_save converts Mermaid text into a .oak file and renders an SVG next to it', async () => {
      const path = join(files(), 'desde-mermaid.oak');
      const data = await okData('diagram_save', { path, text: SAMPLES.lossyMmd, render: ['svg'] });
      expect(data).toMatchObject({ file: path, type: 'flow', lines: expect.any(Number), files: { svg: expect.stringMatching(/desde-mermaid\.svg$/) } });
      expect(data.lost).toEqual(expect.arrayContaining([expect.any(String)]));
      expect(loadSource(await readFile(path, 'utf8'), 'oak').errors).toEqual([]);
      expect(existsSync(join(files(), 'desde-mermaid.svg'))).toBe(true);
    });

    it('diagram_save imports Excalidraw and applies ops to the current file', async () => {
      const path = join(files(), 'pizarra.oak');
      await okData('diagram_save', { path, text: EXCALIDRAW });
      expect(await readFile(path, 'utf8')).toMatch(/inicio -> fin/);
      await okData('diagram_save', { path, ops: [{ op: 'set', id: 'inicio', fields: { label: 'Comienzo' } }] });
      expect(await readFile(path, 'utf8')).toContain('"Comienzo"');
    });

    it('diagram_save says what looks wrong in the drawing, and nothing when it is good', async () => {
      const path = join(dir, 'guardado-avisos.oak');
      const oak = (color: string): string => `flow down format 6\na "A" [fill: "#111111", textColor: "${color}"]\nb "B"\na -> b\n`;
      expect((await okData('diagram_save', { path, text: oak('#222222') })).issues).toMatchObject([{ rule: 'text-contrast', nodes: ['A'] }]);
      expect((await okData('diagram_save', { path, text: oak('#ffffff') })).issues).toEqual([]);
    });

    it('diagram_save does not touch the file when the result is invalid', async () => {
      const path = join(files(), 'pizarra.oak');
      const before = await readFile(path, 'utf8');
      const bad = await call('diagram_save', { path, text: SAMPLES.danglingOak });
      expect(bad.isError).toBe(true);
      expect(await readFile(path, 'utf8')).toBe(before);
    });

    it('the granular tools and explain_element work on a file with path, without a panel', async () => {
      const path = join(files(), 'graph.json');
      expect(await okData('add_node', { path, label: 'Cola', tech: 'gcp.pubsub', parent: 'gcp', from: 'api' })).toMatchObject({ file: path, changed: true, done: [{ command: 'add_node', ids: expect.arrayContaining(['cola']) }] });
      expect(JSON.parse(await readFile(path, 'utf8'))).toMatchObject({ zones: [{ id: 'gcp', nodes: [{ id: 'api' }, { id: 'cola' }] }] });
      await okData('style', { path, ids: ['api->cola'], line: 'dashed', route: 'curved' });
      expect(await okData('explain_element', { path, id: 'cola' })).toMatchObject({ container: [{ kind: 'zone', id: 'gcp', label: 'GCP' }], connections: { in: [{ from: 'api', to: 'cola' }] } });
      expect(JSON.parse(await readFile(path, 'utf8'))).toMatchObject({ edges: [{}, { from: 'api', to: 'cola', line: 'dashed', route: 'curved' }] });
    });

    it('converts an Excalidraw drawing with the convert tool', async () => {
      const text = textField(await okData('convert', { text: EXCALIDRAW, to: 'oak' }));
      expect(text).toMatch(/^flow\b/);
      expect(text).toContain('inicio -> fin');
    });
  });

  describe('canvas tools', () => {
    const canvasDir = (): string => join(dir, 'canvas');
    let url = '';
    const FlowFileSchema = z.object({
      nodes: z.array(z.object({ id: z.string(), label: z.string().optional(), sub: z.string().optional() })),
      edges: z.array(z.object({ from: z.string(), to: z.string() })),
      lanes: z.array(z.object({ nodes: z.array(z.string()) })),
      positions: z.record(z.string(), z.object({ x: z.number(), y: z.number() })).optional(),
    });
    const flowFile = async () => FlowFileSchema.parse(JSON.parse(await readFile(join(canvasDir(), 'flow.json'), 'utf8')));
    const report = (body: Record<string, unknown>): Promise<Response> =>
      fetch(new URL('api/panel', url), { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ viewport: { zoom: 1.25 }, dirty: false, ...body }) });

    it('says to call live_preview when no panel is running', async () => {
      const result = await call('canvas_state');
      expect(result.isError).toBe(true);
      expect(errorOf(result).message).toMatch(/live_preview/);
    });

    it('live_preview starts the panel and announces it', async () => {
      const data = await okData('live_preview', { dir: canvasDir(), open: false });
      url = z.string().parse(data.url);
      expect(data).toMatchObject({ dir: canvasDir(), reused: false });
      expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
      expect(JSON.parse(await readFile(DISCOVERY, 'utf8'))).toMatchObject({ url, dir: canvasDir() });
    });

    it('canvas_state errors clearly while no tab has the panel open', async () => {
      const result = await call('canvas_state');
      expect(result.isError).toBe(true);
      expect(errorOf(result).message).toMatch(/no tab has it open/);
    });

    it('canvas_state shows the open file, the selected elements with their JSON and the files', async () => {
      expect((await report({ clientId: 'fake-tab', file: 'flow.json', selection: ['recv', 'edges.0'] })).status).toBe(200);
      const data = await okData('canvas_state');
      expect(data).toMatchObject({ url, dir: canvasDir(), file: 'flow.json', zoom: 1.25 });
      expect(data.selection).toEqual([
        { id: 'recv', element: { id: 'recv', label: 'Receive message', sub: 'pull · ≤ 5,000 in flight' } },
        { id: 'edges.0', element: { from: 'start', to: 'recv' } },
      ]);
      expect(data.files).toContainEqual({ file: 'mini.oak', kind: 'flow', format: 'oak', valid: true });
    });

    it('canvas_edit set and move change the open .json file', async () => {
      const data = await okData('canvas_edit', { ops: [{ op: 'set', id: 'recv', fields: { label: 'Recibir', sub: null } }, { op: 'move', id: 'recv', x: 120, y: 40 }] });
      expect(data).toMatchObject({ file: 'flow.json', changed: true, done: [{ command: 'set', ids: expect.arrayContaining(['recv']) }, { command: 'move', ids: expect.arrayContaining(['recv']) }] });
      const saved = await flowFile();
      expect(saved.nodes.find((n) => n.id === 'recv')).toEqual({ id: 'recv', label: 'Recibir' });
      expect(saved.positions?.recv).toEqual({ x: 120, y: 40 });
    });

    it('canvas_edit add and delete keep the diagram consistent', async () => {
      await okData('canvas_edit', { file: 'flow.json', ops: [{ op: 'add', to: 'nodes', item: { id: 'nuevo', label: 'Nuevo' }, index: 0 }, { op: 'add', to: 'edges', item: { from: 'nuevo', to: 'start' } }] });
      expect((await flowFile()).nodes[0]).toEqual({ id: 'nuevo', label: 'Nuevo' });
      await okData('canvas_edit', { ops: [{ op: 'delete', ids: ['parse', 'recv'] }] });
      const saved = await flowFile();
      expect(saved.nodes.map((n) => n.id)).not.toContain('parse');
      expect(saved.edges.some((e) => ['parse', 'recv'].includes(e.from) || ['parse', 'recv'].includes(e.to))).toBe(false);
      expect(saved.lanes[0]?.nodes).not.toContain('parse');
      expect(saved.positions?.recv).toBeUndefined();
    });

    it('canvas_edit works on a .oak file and replace keeps the given text', async () => {
      await okData('canvas_edit', {
        file: 'mini.oak',
        ops: [
          { op: 'set', id: 'a', fields: { label: 'Alfa' } },
          { op: 'add', to: 'nodes', item: { id: 'c', label: 'C' } },
          { op: 'add', to: 'edges', item: { from: 'b', to: 'c' } },
          { op: 'move', id: 'c', x: 10, y: 20 },
        ],
      });
      const oak = await readFile(join(canvasDir(), 'mini.oak'), 'utf8');
      expect(loadSource(oak, 'oak').errors).toEqual([]);
      expect(oak).toContain('"Alfa"');
      expect(oak).toMatch(/b -> c/);
      expect(oak).toMatch(/@ ?10, ?20/);
      await okData('canvas_edit', { file: 'mini.oak', ops: [{ op: 'delete', ids: ['b'] }] });
      expect(await readFile(join(canvasDir(), 'mini.oak'), 'utf8')).not.toMatch(/-> c|b ->/);
      const replaced = 'flow\ntitle "Nuevo"\n\nx "X"\ny "Y"\n\nx -> y\n';
      await okData('canvas_edit', { file: 'mini.oak', ops: [{ op: 'replace', text: replaced }] });
      expect(await readFile(join(canvasDir(), 'mini.oak'), 'utf8')).toBe(replaced);
    });

    it('canvas_edit refuses invalid results with the line, and read-only formats', async () => {
      const bad = await call('canvas_edit', { file: 'mini.oak', ops: [{ op: 'replace', text: 'flow\n\na "A"\na -> fantasma\n' }] });
      expect(bad.isError).toBe(true);
      // A refusal of the panel has its lines inside the message, not as problems.
      expect(errorOf(bad)).toMatchObject({ code: 'invalid_diagram', problems: [{ line: 4, path: 'edges.0.to' }] });
      const several = await call('canvas_edit', { file: 'mini.oak', ops: [{ op: 'replace', text: 'flow\n\na "A" [fil: #ff0000]\na -> fantasma\n' }] });
      expect(errorOf(several).problems).toMatchObject([{ line: 3, message: expect.stringContaining('`fill`') }, { line: 4, message: expect.stringContaining('create "fantasma"') }]);
      const mmd = await call('canvas_edit', { file: 'old.mmd', ops: [{ op: 'delete', ids: ['A'] }] });
      expect(mmd.isError).toBe(true);
      expect(errorOf(mmd).message).toMatch(/read only.+convert/);
    });

    it('canvas_state lists the comments of the open file, unresolved first', async () => {
      await report({ clientId: 'fake-tab', file: 'talk.json', page: null, selection: [] });
      const data = await okData('canvas_state');
      expect(data.comments).toEqual([
        { id: 'duda', on: 'a', resolved: false, by: 'Ana', at: '2026-12-14T10:00:00Z', text: '¿Esto va en Cloud Run?', replies: [] },
        { id: 'viejo', x: 10, y: 10, resolved: true, text: 'Ya está', replies: [] },
      ]);
    });

    it('list_comments filters the unresolved ones and names the page of a pages document', async () => {
      expect(await okData('list_comments', { file: 'talk.json', unresolved: true })).toMatchObject({ file: 'talk.json', comments: [{ id: 'duda', resolved: false }] });
      expect(await okData('list_comments', { file: 'book.json' })).toMatchObject({ comments: [{ id: 'duda', page: 'p1', on: 'a' }, { id: 'viejo', page: 'p1' }] });
    });

    it('reply_comment adds the agent reply, resolves it and saves through the canvas edit path', async () => {
      const data = await okData('reply_comment', { file: 'talk.json', id: 'duda', text: 'Sí, con min 1', resolve: true });
      expect(data).toMatchObject({ file: 'talk.json', changed: true, done: [{ command: 'reply_comment', ids: expect.any(Array) }] });
      const saved = z
        .object({ comments: z.array(z.object({ id: z.string(), resolved: z.boolean().optional(), replies: z.array(z.object({ by: z.string(), at: z.string(), text: z.string() })).optional() })) })
        .parse(JSON.parse(await readFile(join(canvasDir(), 'talk.json'), 'utf8')));
      const duda = saved.comments.find((c) => c.id === 'duda');
      expect(duda?.resolved).toBe(true);
      expect(duda?.replies).toEqual([{ by: 'Agente · open-arch-kit-tests', at: expect.stringMatching(/^\d{4}-\d\d-\d\dT.+Z$/), text: 'Sí, con min 1' }]);
      await okData('reply_comment', { file: 'book.json', id: 'duda', text: 'Visto' });
      expect(await readFile(join(canvasDir(), 'book.json'), 'utf8')).toContain('"Visto"');
    });

    it('reply_comment names the existing comments when the id is unknown', async () => {
      const result = await call('reply_comment', { file: 'talk.json', id: 'nada', text: 'x' });
      expect(result.isError).toBe(true);
      expect(errorOf(result).message).toMatch(/"nada"[\s\S]*viejo, duda/);
    });

    it('canvas_screenshot returns the open diagram as a PNG with the selection', async () => {
      await report({ clientId: 'fake-tab', file: 'flow.json', selection: ['valid'] });
      const result = await call('canvas_screenshot', { selectionOnly: true });
      expect(result.isError ?? false, textOf(result)).toBe(false);
      expect(dataOf(result)).toEqual({ file: 'flow.json', width: expect.any(Number), height: expect.any(Number), selection: ['valid'] });
      const image = result.content.find((c) => c.type === 'image');
      if (image?.type !== 'image') throw new Error('no image content');
      expect(image.mimeType).toBe('image/png');
      expect(Buffer.from(image.data, 'base64').subarray(0, 4).toString('hex')).toBe('89504e47');
    }, 60_000);

    describe('granular canvas tools', () => {
      const GraphSchema = z.object({
        zones: z.array(z.object({ nodes: z.array(z.object({ id: z.string(), fill: z.string().optional(), z: z.number().optional() })) })),
        edges: z.array(z.object({ from: z.string(), to: z.string(), label: z.string().optional(), line: z.string().optional() })),
        positions: z.record(z.string(), z.object({ x: z.number(), y: z.number() })).optional(),
        comments: z.array(z.object({ id: z.string(), on: z.string().optional(), by: z.string().optional(), resolved: z.boolean().optional(), replies: z.array(z.object({ text: z.string() })).optional() })).optional(),
      });
      const graph = async () => GraphSchema.parse(JSON.parse(await readFile(join(canvasDir(), 'graph.json'), 'utf8')));

      it('add_node adds a connected node to a zone of the open file and pins it', async () => {
        await report({ clientId: 'fake-tab', file: 'graph.json', selection: [] });
        const text = await okData('add_node', { label: 'Base de datos', tech: 'gcp.cloudsql', parent: 'gcp', from: 'api', edgeLabel: 'SQL', x: 400, y: 80 });
        expect(text).toMatchObject({ file: 'graph.json', changed: true, done: [{ command: 'add_node', ids: expect.arrayContaining(['base-de-datos']) }], lines: { before: expect.any(Number), after: expect.any(Number) } });
        const saved = await graph();
        expect(saved.zones[0]?.nodes.map((n) => n.id)).toEqual(['api', 'base-de-datos']);
        expect(saved.edges[1]).toEqual({ from: 'api', to: 'base-de-datos', label: 'SQL' });
        expect(saved.positions?.['base-de-datos']).toEqual({ x: 400, y: 80 });
      });

      it('move and style change positions, node paint and edge style', async () => {
        await okData('move', { moves: [{ id: 'api', x: 200, y: 60 }] });
        await okData('style', { ids: ['api', 'api->base-de-datos'], fill: '#e0f2fe', line: 'dashed' });
        const saved = await graph();
        expect(saved.positions?.api).toEqual({ x: 200, y: 60 });
        expect(saved.zones[0]?.nodes[0]?.fill).toBe('#e0f2fe');
        expect(saved.edges[1]?.line).toBe('dashed');
      });

      it('style sets z on a node and rejects values out of range', async () => {
        await okData('style', { ids: ['api'], z: 3 });
        expect((await graph()).zones[0]?.nodes[0]).toMatchObject({ z: 3 });
        expect((await call('style', { ids: ['api'], z: 1.5 })).isError).toBe(true);
        expect((await call('style', { ids: ['api'], z: 2_000_000 })).isError).toBe(true);
      });

      it('style says which fields do not apply', async () => {
        const result = await call('style', { ids: ['gcp'], route: 'curved' });
        expect(result.isError).toBe(true);
        expect(errorOf(result).message).toMatch(/route does not apply to gcp/);
      });

      it('a refusal says which tool does what was asked', async () => {
        const refusal = /"title" is not written here: change the text of the element/;
        for (const where of [{}, { path: join(canvasDir(), 'graph.json') }]) {
          const result = await call('set_fields', { ...where, ids: ['api'], fields: { title: 'X' } });
          expect(result.isError).toBe(true);
          const error = errorOf(result);
          expect(error).toMatchObject({ code: 'refused', message: expect.stringMatching(refusal) });
          expect(error.fixes?.slice(0, 2)).toEqual(['Use set_text.', 'Use diagram_settings.']);
        }
      });

      it('explain_element describes a node with its zone, connections and code source', async () => {
        expect(await okData('explain_element', { id: 'api' })).toMatchObject({
          file: 'graph.json',
          id: 'api',
          kind: 'node',
          type: 'architecture',
          label: 'Core API',
          connections: { in: [{ from: 'user', to: 'api', label: 'HTTPS' }], out: [{ from: 'api', to: 'base-de-datos', label: 'SQL' }] },
          references: { source: 'src/api' },
        });
      });

      it('start_thread pins a comment and resolve_thread resolves and reopens it', async () => {
        const started = await okData('start_thread', { on: 'api', text: '¿Min instances 1?' });
        expect(started).toMatchObject({ file: 'graph.json', changed: true, done: [{ command: 'start_thread' }] });
        expect(started).not.toHaveProperty('lines');
        const thread = (await graph()).comments?.[0];
        expect(thread).toMatchObject({ on: 'api', by: 'Agente · open-arch-kit-tests' });
        const id = thread?.id ?? '';
        await okData('resolve_thread', { id, text: 'Sí' });
        expect((await graph()).comments?.[0]).toMatchObject({ resolved: true, replies: [{ text: 'Sí' }] });
        expect(await okData('resolve_thread', { id, reopen: true })).toMatchObject({ file: 'graph.json', changed: true, done: [{ command: 'resolve_thread' }] });
        expect((await graph()).comments?.[0]?.resolved).toBeFalsy();
        const point = await call('start_thread', { text: 'sin lugar' });
        expect(point.isError).toBe(true);
      });

      it('delete removes a connection given as from->to', async () => {
        await okData('delete', { ids: ['api->base-de-datos'] });
        expect((await graph()).edges).toEqual([{ from: 'user', to: 'api', label: 'HTTPS' }]);
      });

      it('fit_view asks the open panel to frame elements', async () => {
        expect(await okData('fit_view', { ids: ['api'] })).toEqual({ fitted: ['api'] });
        expect(await okData('fit_view', { file: 'graph.json' })).toEqual({ fitted: 'all' });
      });
    });

    it('with an online editor, no tool opens or uses the panel of this computer, though one runs', async () => {
      const online = await startClient({ OAK_SERVER_URL: 'http://127.0.0.1:1' });
      try {
        const names = (await online.listTools()).tools.map((t) => t.name);
        expect(names).toEqual(expect.arrayContaining(['cloud_create_doc', 'cloud_edit_doc', 'canvas_edit', 'explain_element']));
        expect(names.filter((name) => ['live_preview', 'canvas_state', 'canvas_screenshot', 'fit_view'].includes(name))).toEqual([]);
        expect(online.getInstructions()).toContain('cloud_create_doc');
        const res = CallToolResultSchema.parse(await online.callTool({ name: 'canvas_edit', arguments: { ops: [{ op: 'delete', ids: ['x'] }] } }));
        expect(res.isError).toBe(true);
        expect(errorOf(res).message).toContain('cloud_create_doc');
      } finally {
        await online.close();
      }
    });

    it('another MCP process finds the panel through the discovery file and live_preview reuses it', async () => {
      const second = await startClient();
      try {
        const state = CallToolResultSchema.parse(await second.callTool({ name: 'canvas_state', arguments: {} }, CallToolResultSchema, { timeout: 60_000 }));
        expect(dataOf(state)).toMatchObject({ url });
        const again = CallToolResultSchema.parse(await second.callTool({ name: 'live_preview', arguments: { dir: canvasDir(), open: false } }, CallToolResultSchema, { timeout: 60_000 }));
        expect(dataOf(again)).toMatchObject({ url, dir: canvasDir(), reused: true });
      } finally {
        await second.close();
      }
    });
  });
});
