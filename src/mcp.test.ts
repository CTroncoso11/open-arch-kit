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

async function okText(name: string, args: Record<string, unknown> = {}): Promise<string> {
  const result = await call(name, args);
  expect(result.isError ?? false, textOf(result)).toBe(false);
  return textOf(result);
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
    expect(prompt.messages[0]?.content).toMatchObject({ type: 'text', text: expect.stringContaining('discover_architecture con dir "/repo" y outPath "/repo/docs/arquitectura.oak"') });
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
      const text = await okText('guide');
      expect(text).toBe(guideAnswer('json'));
      expect(text.length).toBeLessThan(guideText('json').length / 2);
    });

    it('returns one chapter of the .oak language', async () => {
      const text = await okText('guide', { topic: 'dsl', chapter: 'flow' });
      expect(text).toBe(guideAnswer('dsl', 'flow'));
      expect(await okText('guide', { topic: 'dsl' })).toContain('flow');
    });
  });

  describe('validate', () => {
    it('accepts an inline spec', async () => {
      const spec = { type: 'flow', title: 'Inline', nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ from: 'a', to: 'b' }] };
      expect(await okText('validate', { spec })).toBe('OK · flow · "Inline"');
    });

    it('accepts .oak text', async () => {
      expect(await okText('validate', { text: SAMPLES.flowOak })).toBe('OK · flow · "Mini"');
    });

    it('accepts Mermaid text and lists the losses', async () => {
      const text = await okText('validate', { text: SAMPLES.lossyMmd });
      expect(text).toMatch(/^OK · flow/);
      expect(text).toContain('No se pudo llevar:\n- ');
    });

    it('accepts a file path', async () => {
      expect(await okText('validate', { path: join(dir, 'flow.json') })).toBe('OK · flow · "Ingest: from message to price table"');
    });

    it.each([
      ['a .oak syntax error', { text: SAMPLES.brokenOak }, /texto:2:5 /],
      ['a schema error in JSON text', { text: SAMPLES.invalidSchemaJson }, /texto:3:\d+ /],
    ])('returns isError with the line for %s', async (_label, args, pattern) => {
      const result = await call('validate', { ...args });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toMatch(pattern);
    });

    it('rejects an edge to a missing node', async () => {
      const result = await call('validate', { text: SAMPLES.danglingOak });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toMatch(/texto:4:\d+ /);
    });

    it('returns isError for a missing file', async () => {
      const result = await call('validate', { path: join(dir, 'missing.json') });
      expect(result.isError).toBe(true);
    });

    it('returns isError when no source is given', async () => {
      const result = await call('validate', { kind: 'diagram' });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('Pasa spec');
    });
  });

  describe('render_diagram', () => {
    it('writes only SVG without a preview', async () => {
      const outDir = join(dir, 'svg-only');
      const result = await call('render_diagram', { path: join(dir, 'mini.oak'), outDir, formats: ['svg'], preview: false });
      expect(result.isError ?? false, textOf(result)).toBe(false);
      expect(result.content.some((c) => c.type === 'image')).toBe(false);
      expect(textOf(result)).toMatch(/^flow · \d+×\d+ px\nsvg: .+mini\.svg$/);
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
      const text = await okText('convert', { path: join(dir, 'flow.json'), to, outPath });
      expect(text).toContain(`Guardado en ${outPath}`);
      expect(await readFile(outPath, 'utf8')).toMatch(pattern);
    });

    it('converts Mermaid text to .oak and lists the losses', async () => {
      const text = await okText('convert', { text: SAMPLES.lossyMmd, to: 'oak' });
      const oak = text.split('\n\nNo se pudo llevar:')[0] ?? '';
      expect(loadSource(oak, 'oak').errors).toEqual([]);
      expect(text).toContain('No se pudo llevar:\n- ');
    });

    it('returns isError for broken input', async () => {
      const result = await call('convert', { text: SAMPLES.brokenOak, to: 'json' });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toMatch(/texto:2:5 /);
    });
  });

  describe('discover_architecture and drift_report', () => {
    it('maps a repository, saves .oak and attaches a picture', async () => {
      const outPath = join(dir, 'map.oak');
      const result = await call('discover_architecture', { dir: join(dir, 'repo'), outPath });
      expect(result.isError ?? false, textOf(result)).toBe(false);
      expect(textOf(result)).toContain(`Guardado en ${outPath}`);
      expect(result.content.some((c) => c.type === 'image')).toBe(true);
      const oak = await readFile(outPath, 'utf8');
      expect(loadSource(oak, 'oak').errors).toEqual([]);
      expect(oak).toMatch(/source: "?src\/api"?/);
    });

    it('reports a module added after the map, then updates the diagram', async () => {
      const diagram = join(dir, 'drift.json');
      await okText('discover_architecture', { dir: join(dir, 'repo'), outPath: diagram, preview: false });
      await mkdir(dirname(join(dir, MINI_REPO_WEB.path)), { recursive: true });
      await writeFile(join(dir, MINI_REPO_WEB.path), MINI_REPO_WEB.text, 'utf8');
      expect(await okText('drift_report', { dir: join(dir, 'repo'), diagram })).toContain('src/web');
      expect(await okText('drift_report', { dir: join(dir, 'repo'), diagram, write: true })).toContain(`Diagrama actualizado: ${diagram}`);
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
      const text = await okText('discover_database', { sqlitePath: dbPath, outPath });
      expect(text).toContain(`Guardado en ${outPath}`);
      expect(text).toContain('3 tablas');
      expect(text).toContain('2 relaciones');
      expect(text).toContain('Advertencias:');
      expect(text).toContain('se plegó');
      const saved = z.object({
        type: z.literal('er'),
        title: z.string(),
        entities: z.array(z.object({ id: z.string() })),
        relations: z.array(z.object({ from: z.string(), to: z.string() })),
      }).parse(JSON.parse(await readFile(outPath, 'utf8')));
      expect(saved.title).toBe('mcp-tienda · datos');
      expect(saved.entities.map((entity) => entity.id)).toEqual(['clientes', 'pedidos', 'productos']);
      expect(saved.relations).toHaveLength(2);
      expect(text).toContain('"type": "er"');
    });

    it('returns the diagram as .oak without outPath and fails clearly for a missing source', async () => {
      const text = await okText('discover_database', { sqlitePath: join(dir, 'mcp-tienda.db') });
      expect(text).toMatch(/^er\n[\s\S]*^entity clientes/m);
      const missing = await call('discover_database', {});
      expect(missing.isError).toBe(true);
      expect(textOf(missing)).toContain('Falta la URL de conexión o la ruta de SQLite');
    });
  });

  describe('catalogs', () => {
    it('finds cloud icons by query', async () => {
      expect(await okText('list_icons', { query: 'firestore' })).toMatch(/^cloud:gcp-firestore {2}/m);
    });

    it('lists local icons without a query', async () => {
      expect(await okText('list_icons')).toMatch(/^Locales: .+/);
    });

    it('filters the tech catalog', async () => {
      const text = await okText('list_tech', { filter: 'gcp' });
      expect(text).toMatch(/^gcp\.firestore\s/m);
      const rows = text.split('\n').filter((l) => l && !l.startsWith('## '));
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) expect(row.toLowerCase()).toContain('gcp');
    });

    it('says when the tech filter matches nothing', async () => {
      expect(await okText('list_tech', { filter: 'zzz-no-existe' })).toBe('(sin resultados)');
    });

    it('lists the shape catalog filtered by type and text', async () => {
      const all = await okText('list_shapes');
      expect(all.split('\n').length).toBeGreaterThan(40);
      const flow = await okText('list_shapes', { type: 'flow', filter: 'decision' });
      expect(flow).toContain('flow-decision · Decisión · Diagrama de flujo · flow');
      expect(await okText('list_shapes', { filter: 'limit' })).toContain('c4-boundary · Límite · C4 · architecture');
      expect(await okText('list_shapes', { filter: 'LÍMITE' })).toContain('c4-boundary · Límite · C4 · architecture');
      expect(await okText('list_shapes', { filter: 'zzz-no-existe' })).toBe('(sin resultados)');
    });

    it('find_icons_for maps a Spanish concept to icons, tech keys and logos', async () => {
      const text = await okText('find_icons_for', { concept: 'cola de mensajes' });
      expect(text).toContain('Íconos locales (icon): queue, pubsub, stream');
      expect(text).toMatch(/^- gcp\.pubsub /m);
      expect(text).toMatch(/^- si:rabbitmq /m);
      expect(await okText('find_icons_for', { concept: 'pago' })).toContain('payment');
    });

    it('lists the starter templates, filtered by type', async () => {
      expect(await okText('list_starter_templates')).toMatch(new RegExp(`^${TEMPLATES.length} plantillas`));
      const arch = await okText('list_starter_templates', { type: 'architecture' });
      expect(arch).toMatch(/^3 plantillas/);
      expect(arch).toContain('- c4-contexto · architecture · ');
    });

    it('get_starter_template returns .oak or JSON text and names the templates for an unknown id', async () => {
      expect(await okText('get_starter_template', { id: 'login-oauth' })).toMatch(/\n\nsequence\b/);
      const json = await okText('get_starter_template', { id: 'login-oauth', format: 'json' });
      expect(JSON.parse(json.slice(json.indexOf('{')))).toMatchObject({ type: 'sequence' });
      const bad = await call('get_starter_template', { id: 'nada' });
      expect(bad.isError).toBe(true);
      expect(textOf(bad)).toContain('Plantillas: proceso-aprobacion,');
    });
  });

  describe('file mode', () => {
    const files = (): string => join(dir, 'files');

    it('diagram_create writes a template as .oak, validated, and refuses to overwrite', async () => {
      const text = await okText('diagram_create', { dir: files(), template: 'proceso-aprobacion' });
      const path = join(files(), 'proceso-aprobacion.oak');
      expect(text.startsWith(`Creado ${path} · flow · "`)).toBe(true);
      expect(loadSource(await readFile(path, 'utf8'), 'oak').errors).toEqual([]);
      const again = await call('diagram_create', { dir: files(), template: 'proceso-aprobacion' });
      expect(again.isError).toBe(true);
      expect(textOf(again)).toContain('Ya existe');
    });

    it('diagram_create makes a JSON file from a type with a title', async () => {
      await okText('diagram_create', { dir: files(), type: 'state', title: 'Pedido', name: 'pedido', format: 'json' });
      expect(JSON.parse(await readFile(join(files(), 'pedido.json'), 'utf8'))).toMatchObject({ type: 'state', title: 'Pedido' });
    });

    it('diagram_open returns the validation, the .oak text and the JSON spec', async () => {
      const text = await okText('diagram_open', { path: join(files(), 'graph.json') });
      expect(text).toContain('Validación: OK · architecture');
      expect(text).toMatch(/--- \.oak \(equivalente\) ---\narchitecture\b/);
      expect(text).toContain('--- JSON ---\n{');
      const broken = join(files(), 'roto.oak');
      await writeFile(broken, SAMPLES.brokenOak, 'utf8');
      expect(await okText('diagram_open', { path: broken })).toMatch(/Validación: con errores\n.+roto\.oak:2:5/);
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
          JSON.parse(textOf(await call('diagram_open', { path })).split('--- JSON ---\n')[1] ?? '{}'),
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
          expect(await okText('order', { path, ids: ['a'], to: 'front' })).toMatch(/^Guardado .+: a queda al frente \(z 1\)\n.*\nOrden de fondo a frente: b, c, bg, a\./s);
          expect(await zOfIds(path)).toMatchObject({ a: 1 });
          expect(await okText('order', { path, ids: ['c'], to: 'back' })).toContain('Orden de fondo a frente: c, b, bg, a.');
          expect((await zOfIds(path)).c).toBe(-1);
          expect(await okText('order', { path, ids: ['a'], to: 'backward' })).toContain('Orden de fondo a frente: c, b, a, bg.');
          expect(await okText('order', { path, ids: ['b'], to: 'forward' })).toMatch(/b sube un nivel/);
        });
      }

      it('keeps the relative order of several ids sent to the front', async () => {
        const path = await fresh('capas-multi.json', JSON_STACK);
        const text = await okText('order', { path, ids: ['b', 'a'], to: 'front' });
        expect(text).toContain('a, b quedan al frente');
        expect(text).toContain('Orden de fondo a frente: c, bg, a, b.');
      });

      it('writes nothing when the elements are already there and removes z that returns to 0', async () => {
        const path = await fresh('capas-noop.json', JSON_STACK);
        const before = await readFile(path, 'utf8');
        expect(await okText('order', { path, ids: ['bg'], to: 'front' })).toMatch(/^Sin cambios: bg ya está arriba/);
        expect(await readFile(path, 'utf8')).toBe(before);
        await okText('order', { path, ids: ['a'], to: 'front' });
        await okText('order', { path, ids: ['b'], to: 'front' });
        await okText('style', { path, ids: ['a', 'b'], z: null });
        expect(await zOfIds(path)).toEqual({ a: undefined, b: undefined, c: undefined, bg: undefined });
      });

      it('style_rule gives a style to one page or to the whole file, and style uses it', async () => {
        const page = (id: string): object => ({ id, name: id, diagram: { type: 'flow', nodes: [{ id: 'a', label: 'A' }], edges: [] } });
        const path = await fresh('estilos.json', JSON.stringify({ type: 'pages', pages: [page('uno'), page('dos')] }));
        await okText('style_rule', { path, page: 'dos', action: 'set_style', name: '.critico', look: { opacity: 0.5 } });
        await okText('style_rule', { path, action: 'set_color', name: 'marca', value: '#c33c00', level: 'file' });
        await okText('style', { path, page: 'dos', ids: ['a'], class: 'critico', fill: 'marca' });
        expect(JSON.parse(await readFile(path, 'utf8'))).toMatchObject({
          format: 2,
          colors: { marca: '#c33c00' },
          pages: [page('uno'), { diagram: { styles: { '.critico': { order: 1, opacity: 0.5 } }, nodes: [{ class: 'critico', fill: 'marca' }] } }],
        });
        expect(textOf(await call('style_rule', { path, page: 'dos', action: 'remove_style', name: '.critico' }))).toMatch(/en uso: dos: a\./);
      });

      it('rejects forward or backward with several ids, unknown ids and elements that do not stack', async () => {
        const path = await fresh('capas-errors.json', JSON_STACK);
        const several = await call('order', { path, ids: ['a', 'b'], to: 'forward' });
        expect(several.isError).toBe(true);
        expect(textOf(several)).toMatch(/exactamente un id/);
        const unknown = await call('order', { path, ids: ['fantasma'], to: 'front' });
        expect(unknown.isError).toBe(true);
        expect(textOf(unknown)).toContain('no existe el elemento "fantasma"');
        const edge = await call('order', { path, ids: ['edges.0'], to: 'front' });
        expect(edge.isError).toBe(true);
      });
    });

    it('diagram_save converts Mermaid text into a .oak file and renders an SVG next to it', async () => {
      const path = join(files(), 'desde-mermaid.oak');
      const text = await okText('diagram_save', { path, text: SAMPLES.lossyMmd, render: ['svg'] });
      expect(text).toMatch(/^Guardado .+desde-mermaid\.oak · flow · \d+ líneas\n.+desde-mermaid\.svg/);
      expect(text).toContain('No se pudo llevar:');
      expect(loadSource(await readFile(path, 'utf8'), 'oak').errors).toEqual([]);
      expect(existsSync(join(files(), 'desde-mermaid.svg'))).toBe(true);
    });

    it('diagram_save imports Excalidraw and applies ops to the current file', async () => {
      const path = join(files(), 'pizarra.oak');
      await okText('diagram_save', { path, text: EXCALIDRAW });
      expect(await readFile(path, 'utf8')).toMatch(/inicio -> fin/);
      await okText('diagram_save', { path, ops: [{ op: 'set', id: 'inicio', fields: { label: 'Comienzo' } }] });
      expect(await readFile(path, 'utf8')).toContain('"Comienzo"');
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
      expect(await okText('add_node', { path, label: 'Cola', tech: 'gcp.pubsub', parent: 'gcp', from: 'api' })).toMatch(/^Guardado .+graph\.json: agrega cola en gcp\n.+Archivo validado y escrito\.$/);
      await okText('style', { path, ids: ['api->cola'], line: 'dashed', route: 'curved' });
      const explained = await okText('explain_element', { path, id: 'cola' });
      expect(explained).toContain('Dentro de: zona gcp ("GCP")');
      expect(explained).toContain('Entradas (1):\n- api → cola');
      expect(JSON.parse(await readFile(path, 'utf8'))).toMatchObject({ edges: [{}, { from: 'api', to: 'cola', line: 'dashed', route: 'curved' }] });
    });

    it('converts an Excalidraw drawing with the convert tool', async () => {
      const text = await okText('convert', { text: EXCALIDRAW, to: 'oak' });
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
      expect(textOf(result)).toMatch(/live_preview/);
    });

    it('live_preview starts the panel and announces it', async () => {
      const text = await okText('live_preview', { dir: canvasDir(), open: false });
      url = /Panel en vivo: (\S+)/.exec(text)?.[1] ?? '';
      expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
      expect(JSON.parse(await readFile(DISCOVERY, 'utf8'))).toMatchObject({ url, dir: canvasDir() });
    });

    it('canvas_state errors clearly while no tab has the panel open', async () => {
      const result = await call('canvas_state');
      expect(result.isError).toBe(true);
      expect(textOf(result)).toMatch(/ninguna pestaña/);
    });

    it('canvas_state shows the open file, the selected elements with their JSON and the files', async () => {
      expect((await report({ clientId: 'fake-tab', file: 'flow.json', selection: ['recv', 'edges.0'] })).status).toBe(200);
      const text = await okText('canvas_state');
      expect(text).toContain(`Panel: ${url}`);
      expect(text).toContain(`Carpeta: ${canvasDir()}`);
      expect(text).toContain('Archivo abierto: flow.json');
      expect(text).toContain('Zoom: 125%');
      expect(text).toContain('- recv: {"id":"recv","label":"Receive message","sub":"pull · ≤ 5,000 in flight"}');
      expect(text).toContain('- edges.0: {"from":"start","to":"recv"}');
      expect(text).toMatch(/^- mini\.oak · flow · oak$/m);
    });

    it('canvas_edit set and move change the open .json file', async () => {
      const text = await okText('canvas_edit', { ops: [{ op: 'set', id: 'recv', fields: { label: 'Recibir', sub: null } }, { op: 'move', id: 'recv', x: 120, y: 40 }] });
      expect(text).toMatch(/^Guardado flow\.json: recv: label, sub; mueve recv a 120,40/);
      const saved = await flowFile();
      expect(saved.nodes.find((n) => n.id === 'recv')).toEqual({ id: 'recv', label: 'Recibir' });
      expect(saved.positions?.recv).toEqual({ x: 120, y: 40 });
    });

    it('canvas_edit add and delete keep the diagram consistent', async () => {
      await okText('canvas_edit', { file: 'flow.json', ops: [{ op: 'add', to: 'nodes', item: { id: 'nuevo', label: 'Nuevo' }, index: 0 }, { op: 'add', to: 'edges', item: { from: 'nuevo', to: 'start' } }] });
      expect((await flowFile()).nodes[0]).toEqual({ id: 'nuevo', label: 'Nuevo' });
      await okText('canvas_edit', { ops: [{ op: 'delete', ids: ['parse', 'recv'] }] });
      const saved = await flowFile();
      expect(saved.nodes.map((n) => n.id)).not.toContain('parse');
      expect(saved.edges.some((e) => ['parse', 'recv'].includes(e.from) || ['parse', 'recv'].includes(e.to))).toBe(false);
      expect(saved.lanes[0]?.nodes).not.toContain('parse');
      expect(saved.positions?.recv).toBeUndefined();
    });

    it('canvas_edit works on a .oak file and replace keeps the given text', async () => {
      await okText('canvas_edit', {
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
      await okText('canvas_edit', { file: 'mini.oak', ops: [{ op: 'delete', ids: ['b'] }] });
      expect(await readFile(join(canvasDir(), 'mini.oak'), 'utf8')).not.toMatch(/-> c|b ->/);
      const replaced = 'flow\ntitle "Nuevo"\n\nx "X"\ny "Y"\n\nx -> y\n';
      await okText('canvas_edit', { file: 'mini.oak', ops: [{ op: 'replace', text: replaced }] });
      expect(await readFile(join(canvasDir(), 'mini.oak'), 'utf8')).toBe(replaced);
    });

    it('canvas_edit refuses invalid results with the line, and read-only formats', async () => {
      const bad = await call('canvas_edit', { file: 'mini.oak', ops: [{ op: 'replace', text: 'flow\n\na "A"\na -> fantasma\n' }] });
      expect(bad.isError).toBe(true);
      expect(textOf(bad)).toMatch(/L4:\d+/);
      const several = await call('canvas_edit', { file: 'mini.oak', ops: [{ op: 'replace', text: 'flow\n\na "A" [fil: #ff0000]\na -> fantasma\n' }] });
      expect(textOf(several)).toMatch(/L3:\d+ .*escribe `fill`\nL4:\d+ .*crea "fantasma"/);
      const mmd = await call('canvas_edit', { file: 'old.mmd', ops: [{ op: 'delete', ids: ['A'] }] });
      expect(mmd.isError).toBe(true);
      expect(textOf(mmd)).toMatch(/solo lectura.+convert/);
    });

    it('canvas_state lists the comments of the open file, unresolved first', async () => {
      await report({ clientId: 'fake-tab', file: 'talk.json', page: null, selection: [] });
      const text = await okText('canvas_state');
      expect(text).toContain('Comentarios (2 · 1 sin resolver):\n- duda (sobre a): Ana (2026-12-14T10:00:00Z): "¿Esto va en Cloud Run?"\n- viejo (en 10,10) · resuelto');
    });

    it('list_comments filters the unresolved ones and names the page of a pages document', async () => {
      const open = await okText('list_comments', { file: 'talk.json', unresolved: true });
      expect(open).toMatch(/^talk\.json\nComentarios \(1 · 1 sin resolver\):\n- duda /);
      expect(await okText('list_comments', { file: 'book.json' })).toContain('- duda (página p1 · sobre a)');
    });

    it('reply_comment adds the agent reply, resolves it and saves through the canvas edit path', async () => {
      const text = await okText('reply_comment', { file: 'talk.json', id: 'duda', text: 'Sí, con min 1', resolve: true });
      expect(text).toBe('Guardado talk.json: respondió el comentario duda y lo resolvió. El panel ya lo muestra y la persona puede deshacerlo.');
      const saved = z
        .object({ comments: z.array(z.object({ id: z.string(), resolved: z.boolean().optional(), replies: z.array(z.object({ by: z.string(), at: z.string(), text: z.string() })).optional() })) })
        .parse(JSON.parse(await readFile(join(canvasDir(), 'talk.json'), 'utf8')));
      const duda = saved.comments.find((c) => c.id === 'duda');
      expect(duda?.resolved).toBe(true);
      expect(duda?.replies).toEqual([{ by: 'Agente · open-arch-kit-tests', at: expect.stringMatching(/^\d{4}-\d\d-\d\dT.+Z$/), text: 'Sí, con min 1' }]);
      await okText('reply_comment', { file: 'book.json', id: 'duda', text: 'Visto' });
      expect(await readFile(join(canvasDir(), 'book.json'), 'utf8')).toContain('"Visto"');
    });

    it('reply_comment names the existing comments when the id is unknown', async () => {
      const result = await call('reply_comment', { file: 'talk.json', id: 'nada', text: 'x' });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toMatch(/No existe el comentario "nada"\. Comentarios: viejo, duda\./);
    });

    it('canvas_screenshot returns the open diagram as a PNG with the selection', async () => {
      await report({ clientId: 'fake-tab', file: 'flow.json', selection: ['valid'] });
      const result = await call('canvas_screenshot', { selectionOnly: true });
      expect(result.isError ?? false, textOf(result)).toBe(false);
      expect(textOf(result)).toMatch(/^flow\.json · \d+×\d+ px · resaltado: valid$/);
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
        const text = await okText('add_node', { label: 'Base de datos', tech: 'gcp.cloudsql', parent: 'gcp', from: 'api', edgeLabel: 'SQL', x: 400, y: 80 });
        expect(text).toMatch(/^Guardado graph\.json: agrega base-de-datos en gcp\n\d+ → \d+ líneas\. El panel ya lo muestra/);
        const saved = await graph();
        expect(saved.zones[0]?.nodes.map((n) => n.id)).toEqual(['api', 'base-de-datos']);
        expect(saved.edges[1]).toEqual({ from: 'api', to: 'base-de-datos', label: 'SQL' });
        expect(saved.positions?.['base-de-datos']).toEqual({ x: 400, y: 80 });
      });

      it('move and style change positions, node paint and edge style', async () => {
        await okText('move', { moves: [{ id: 'api', x: 200, y: 60 }] });
        await okText('style', { ids: ['api', 'api->base-de-datos'], fill: '#e0f2fe', line: 'dashed' });
        const saved = await graph();
        expect(saved.positions?.api).toEqual({ x: 200, y: 60 });
        expect(saved.zones[0]?.nodes[0]?.fill).toBe('#e0f2fe');
        expect(saved.edges[1]?.line).toBe('dashed');
      });

      it('style sets z on a node and rejects values out of range', async () => {
        await okText('style', { ids: ['api'], z: 3 });
        expect((await graph()).zones[0]?.nodes[0]).toMatchObject({ z: 3 });
        expect((await call('style', { ids: ['api'], z: 1.5 })).isError).toBe(true);
        expect((await call('style', { ids: ['api'], z: 2_000_000 })).isError).toBe(true);
      });

      it('style says which fields do not apply', async () => {
        const result = await call('style', { ids: ['gcp'], route: 'curved' });
        expect(result.isError).toBe(true);
        expect(textOf(result)).toMatch(/route no aplica a gcp/);
      });

      it('a refusal says which tool does what was asked', async () => {
        const result = await call('set_fields', { ids: ['api'], fields: { title: 'X' } });
        expect(result.isError).toBe(true);
        expect(textOf(result)).toMatch(/"title" no se escribe aquí: cambia el texto del elemento.*\n\nCómo arreglarlo:\n- Usa set_text\.\n- Usa diagram_settings\./);
      });

      it('explain_element describes a node with its zone, connections and code source', async () => {
        const text = await okText('explain_element', { id: 'api' });
        expect(text).toMatch(/^graph\.json\napi · nodo de un diagrama architecture · "Core API"/);
        expect(text).toContain('Entradas (1):\n- user → api : HTTPS');
        expect(text).toContain('Salidas (1):\n- api → base-de-datos : SQL');
        expect(text).toContain('- source: src/api');
      });

      it('start_thread pins a comment and resolve_thread resolves and reopens it', async () => {
        expect(await okText('start_thread', { on: 'api', text: '¿Min instances 1?' })).toMatch(/^Guardado graph\.json: abrió el comentario \S+ sobre api\. El panel/);
        const thread = (await graph()).comments?.[0];
        expect(thread).toMatchObject({ on: 'api', by: 'Agente · open-arch-kit-tests' });
        const id = thread?.id ?? '';
        await okText('resolve_thread', { id, text: 'Sí' });
        expect((await graph()).comments?.[0]).toMatchObject({ resolved: true, replies: [{ text: 'Sí' }] });
        expect(await okText('resolve_thread', { id, reopen: true })).toContain('reabrió el comentario');
        expect((await graph()).comments?.[0]?.resolved).toBeFalsy();
        const point = await call('start_thread', { text: 'sin lugar' });
        expect(point.isError).toBe(true);
      });

      it('delete removes a connection given as from->to', async () => {
        await okText('delete', { ids: ['api->base-de-datos'] });
        expect((await graph()).edges).toEqual([{ from: 'user', to: 'api', label: 'HTTPS' }]);
      });

      it('fit_view asks the open panel to frame elements', async () => {
        expect(await okText('fit_view', { ids: ['api'] })).toBe('Vista ajustada en el panel a api.');
        expect(await okText('fit_view', { file: 'graph.json' })).toBe('Vista ajustada en el panel a todo el diagrama.');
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
        expect(textOf(res)).toContain('cloud_create_doc');
      } finally {
        await online.close();
      }
    });

    it('another MCP process finds the panel through the discovery file and live_preview reuses it', async () => {
      const second = await startClient();
      try {
        const state = CallToolResultSchema.parse(await second.callTool({ name: 'canvas_state', arguments: {} }, CallToolResultSchema, { timeout: 60_000 }));
        expect(textOf(state)).toContain(`Panel: ${url}`);
        const again = CallToolResultSchema.parse(await second.callTool({ name: 'live_preview', arguments: { dir: canvasDir(), open: false } }, CallToolResultSchema, { timeout: 60_000 }));
        expect(textOf(again)).toContain(`Panel en vivo: ${url} (ya estaba abierto)`);
      } finally {
        await second.close();
      }
    });
  });
});
