import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { CallToolResultSchema, type CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { speakUsually } from '../i18n/request-lang.js';
import { registerCanvasTools } from './tools-canvas.js';
import { COMMAND_TOOLS, registerCommandTools } from './tools-commands.js';
import { registerCommentTools } from './tools-comments.js';

const GRAPH = {
  type: 'architecture',
  nodes: [{ id: 'user', title: 'Usuario', tech: 'user' }],
  zones: [{ id: 'gcp', title: 'GCP', kind: 'gcp', nodes: [{ id: 'api', title: 'Core API', tech: 'gcp.cloudrun' }] }],
  edges: [{ from: 'user', to: 'api', label: 'HTTPS' }],
};

const GraphSchema = z.object({
  nodes: z.array(z.object({ id: z.string() })),
  zones: z.array(z.object({ nodes: z.array(z.object({ id: z.string(), fill: z.string().optional() })) })),
  edges: z.array(z.object({ from: z.string(), to: z.string(), label: z.string().optional(), line: z.string().optional() })),
  comments: z.array(z.object({ id: z.string(), on: z.string().optional(), resolved: z.boolean().optional(), replies: z.array(z.object({ text: z.string() })).optional() })).optional(),
});

const BOOK = { type: 'pages', pages: [{ id: 'p1', name: 'Uno', diagram: GRAPH }] };

speakUsually('en');

let dir = '';
let client: Client;

const textOf = (r: CallToolResult): string => r.content.flatMap((c) => (c.type === 'text' ? [c.text] : [])).join('\n');
const call = async (name: string, args: Record<string, unknown>): Promise<CallToolResult> =>
  CallToolResultSchema.parse(await client.callTool({ name, arguments: args }, CallToolResultSchema, { timeout: 60_000 }));

async function okData(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const result = await call(name, args);
  expect(result.isError ?? false, textOf(result)).toBe(false);
  return result.structuredContent ?? {};
}

const graph = async (path: string) => GraphSchema.parse(JSON.parse(await readFile(path, 'utf8')));

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oak-mcp-commands-'));
  await writeFile(join(dir, 'graph.json'), JSON.stringify(GRAPH, null, 2));
  await writeFile(join(dir, 'book.json'), JSON.stringify(BOOK, null, 2));
  const server = new McpServer({ name: 'test', version: '0.0.0' });
  registerCanvasTools(server);
  registerCommandTools(server);
  registerCommentTools(server);
  const [a, b] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'tests', version: '0.0.0' });
  await Promise.all([server.connect(a), client.connect(b)]);
});

afterAll(async () => {
  await client.close();
  await rm(dir, { recursive: true, force: true });
});

describe('command tools generated from the registry', () => {
  it('lists every named tool with the target fields and the command arguments', async () => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining([...COMMAND_TOOLS, 'canvas_edit', 'explain_element', 'list_comments']));
    for (const name of ['align', 'distribute', 'auto_arrange', 'rename', 'duplicate', 'reverse_edge', 'reconnect_edge', 'relation_key', 'page_add', 'page_rename', 'page_move', 'page_delete', 'resize', 'rotate', 'set_text', 'set_fields', 'diagram_settings', 'lock', 'edge_route', 'reparent', 'group', 'part_add', 'part_delete', 'part_duplicate', 'part_rename', 'part_key', 'chart_edit', 'gantt_edit', 'animation_edit']) {
      expect(names, name).toContain(name);
    }
    const align = tools.find((t) => t.name === 'align');
    expect(Object.keys(align?.inputSchema.properties ?? {})).toEqual(expect.arrayContaining(['file', 'path', 'page', 'ids', 'mode']));
    const resize = tools.find((t) => t.name === 'resize');
    expect(Object.keys(resize?.inputSchema.properties ?? {})).toEqual(expect.arrayContaining(['file', 'path', 'page', 'ids', 'handle', 'x', 'y', 'w', 'h', 'keepRatio', 'reset']));
    const addNode = tools.find((t) => t.name === 'add_node');
    expect(Object.keys(addNode?.inputSchema.properties ?? {})).toContain('shape');
    const kindSchema = addNode?.inputSchema.properties?.kind;
    const kindHelp =
      typeof kindSchema === 'object' && kindSchema !== null && 'description' in kindSchema && typeof kindSchema.description === 'string'
        ? kindSchema.description
        : '';
    expect(kindHelp).toContain('flow: start');
    expect(kindHelp).toContain('terminator');
    expect(kindHelp).toContain('architecture: box');
    expect(kindHelp).toContain('person');
    expect(kindHelp).toContain('class: class');
    expect(kindHelp).toContain('object');
    expect(kindHelp).toContain('state: state');
    const pageAdd = tools.find((t) => t.name === 'page_add');
    expect(pageAdd?.inputSchema.properties?.diagram).toMatchObject({ type: 'object' });
    const pageMove = tools.find((t) => t.name === 'page_move');
    expect(Object.keys(pageMove?.inputSchema.properties ?? {})).toEqual(expect.arrayContaining(['path', 'id', 'to']));
    expect(Object.keys(pageMove?.inputSchema.properties ?? {})).not.toContain('page');
    const connect = tools.find((t) => t.name === 'connect');
    expect(Object.keys(connect?.inputSchema.properties ?? {})).toEqual(
      expect.arrayContaining(['file', 'path', 'page', 'from', 'to', 'kind', 'label', 'preset', 'start', 'end', 'line', 'fromCard', 'toCard', 'fromRole', 'toRole', 'fromColumns', 'toColumns']),
    );
    const relationKey = tools.find((t) => t.name === 'relation_key');
    expect(Object.keys(relationKey?.inputSchema.properties ?? {})).toEqual(expect.arrayContaining(['file', 'path', 'page', 'id', 'action', 'fromColumns', 'toColumns']));
    const replace = tools.find((t) => t.name === 'replace');
    expect(Object.keys(replace?.inputSchema.properties ?? {})).toEqual(expect.arrayContaining(['file', 'path', 'doc']));
    expect(Object.keys(replace?.inputSchema.properties ?? {})).not.toContain('page');
  });

  it('add_node, style and rename edit a file with path through the shared commands', async () => {
    const path = join(dir, 'graph.json');
    expect(await okData('add_node', { path, label: 'Cola', tech: 'gcp.pubsub', parent: 'gcp', from: 'api' })).toMatchObject({ file: path, changed: true, done: [{ command: 'add_node', ids: expect.arrayContaining(['cola']) as string[] }], lines: { before: expect.any(Number) as number, after: expect.any(Number) as number } });
    await okData('style', { path, ids: ['api->cola'], line: 'dashed' });
    await okData('rename', { path, id: 'cola', to: 'mensajes' });
    const saved = await graph(path);
    expect(saved.zones[0]?.nodes.map((n) => n.id)).toEqual(['api', 'mensajes']);
    expect(saved.edges[1]).toMatchObject({ from: 'api', to: 'mensajes', line: 'dashed' });
  });

  it('delete, start_thread and resolve_thread work and refusals come back as errors', async () => {
    const path = join(dir, 'graph.json');
    const started = await okData('start_thread', { path, on: 'api', text: '¿Min instances 1?' });
    expect(started).toMatchObject({ file: path, changed: true, done: [{ command: 'start_thread' }] });
    expect(started).not.toHaveProperty('lines');
    const opened = (await graph(path)).comments?.[0];
    expect(opened).toMatchObject({ on: 'api' });
    const listed = { id: opened?.id, on: 'api', text: '¿Min instances 1?' };
    expect(await okData('list_comments', { path, unresolved: true })).toMatchObject({ file: path, comments: [{ ...listed, resolved: false, replies: [] }] });
    await okData('resolve_thread', { path, id: opened?.id ?? '', text: 'Sí' });
    expect(await okData('list_comments', { path, unresolved: true })).toEqual({ file: path, comments: [] });
    expect(await okData('list_comments', { path })).toMatchObject({ comments: [{ ...listed, resolved: true, replies: [{ text: 'Sí' }] }] });
    expect((await graph(path)).comments?.[0]).toMatchObject({ resolved: true, replies: [{ text: 'Sí' }] });
    const refused = await call('start_thread', { path, text: 'sin lugar' });
    expect(refused.isError).toBe(true);
    expect(textOf(refused)).toMatch(/\bon\b/);
    await okData('delete', { path, ids: ['api->mensajes'] });
    expect((await graph(path)).edges).toEqual([{ from: 'user', to: 'api', label: 'HTTPS' }]);
  });

  it('animation_edit reads the drawing for the automatic order and takes the page', async () => {
    const path = join(dir, 'motion.json');
    const flow = { type: 'flow', nodes: [{ id: 'b', label: 'B' }, { id: 'a', label: 'A' }], edges: [{ from: 'a', to: 'b' }] };
    await writeFile(path, JSON.stringify({ type: 'pages', pages: [{ id: 'uno', name: 'Uno', diagram: flow }, { id: 'dos', name: 'Dos', diagram: flow }] }));
    await okData('animation_edit', { path, page: 'dos', action: 'set', preset: 'build' });
    await okData('animation_edit', { path, page: 'dos', action: 'auto' });
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({
      type: 'pages',
      pages: [{ id: 'uno', name: 'Uno', diagram: flow }, { id: 'dos', name: 'Dos', diagram: { ...flow, animate: { preset: 'build', steps: [{ ids: ['a'] }, { ids: ['b'] }] } } }],
    });
    const refused = await call('animation_edit', { path, action: 'add_step', ids: ['nadie'] });
    expect(refused.isError).toBe(true);
    expect(textOf(refused)).toMatch(/nadie/);
  });

  it('page tools change a pages document and diagram tools take the page', async () => {
    const path = join(dir, 'book.json');
    await okData('page_add', { path, name: 'Dos', diagram: { type: 'flow', nodes: [{ id: 'a', label: 'A' }], edges: [] } });
    await okData('page_rename', { path, id: 'p1', name: 'Arquitectura' });
    await okData('rename', { path, page: 'p1', id: 'api', to: 'core' });
    const saved = z.object({ pages: z.array(z.object({ id: z.string(), name: z.string().optional() })) }).parse(JSON.parse(await readFile(path, 'utf8')));
    expect(saved.pages.map((p) => p.name)).toEqual(['Arquitectura', 'Dos']);
    expect(await readFile(path, 'utf8')).toContain('"core"');
    await okData('page_move', { path, id: 'p1', to: 1 });
    await okData('page_delete', { path, id: 'p1' });
    expect(z.object({ pages: z.array(z.object({ id: z.string() })) }).parse(JSON.parse(await readFile(path, 'utf8'))).pages).toHaveLength(1);
  });

  it('resize and add_node with a shape work through the shared commands', async () => {
    const path = join(dir, 'resize.json');
    await writeFile(path, JSON.stringify({ type: 'architecture', nodes: [{ id: 'a', title: 'A' }], zones: [], edges: [] }));
    await okData('resize', { path, ids: ['a'], w: 240, h: 120 });
    await okData('add_node', { path, label: 'Cliente', shape: 'c4-person' });
    const saved = z
      .object({
        nodes: z.array(z.object({ id: z.string(), title: z.string().optional(), kind: z.string().optional(), w: z.number().optional(), h: z.number().optional() })),
      })
      .parse(JSON.parse(await readFile(path, 'utf8')));
    expect(saved.nodes.find((n) => n.id === 'a')).toMatchObject({ w: 240, h: 120 });
    expect(saved.nodes.find((n) => n.id === 'cliente')).toMatchObject({ kind: 'person', title: 'Cliente' });
    const refused = await call('resize', { path, ids: ['a'], handle: 'e', x: 1, y: 2, w: 50 });
    expect(refused.isError).toBe(true);
    expect(textOf(refused)).toMatch(/one mode|single mode/);
  });

  it('connect adds an edge with markers, line, multiplicities and roles', async () => {
    const path = join(dir, 'connect.json');
    await writeFile(path, JSON.stringify({ type: 'flow', nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], edges: [] }));
    const edit = await okData('connect', {
      path,
      from: 'a',
      to: 'b',
      label: 'va',
      start: 'circle',
      end: 'open',
      line: 'dotted',
      fromCard: '1',
      toCard: 'n',
      fromRole: 'origen',
      toRole: 'destino',
    });
    expect(edit).toMatchObject({ file: path, changed: true, done: [{ command: 'connect' }] });
    const saved = z.object({ edges: z.array(z.record(z.string(), z.unknown())) }).parse(JSON.parse(await readFile(path, 'utf8')));
    expect(saved.edges).toEqual([
      { from: 'a', to: 'b', label: 'va', start: 'circle', end: 'open', line: 'dotted', fromCard: '1', toCard: 'n', fromRole: 'origen', toRole: 'destino' },
    ]);
  });

  it('nudge shifts elements from their current position', async () => {
    const path = join(dir, 'nudge.json');
    await writeFile(
      path,
      JSON.stringify({ type: 'flow', nodes: [{ id: 'a', label: 'A' }], edges: [], positions: { a: { x: 10, y: 20 } } }),
    );
    const edit = await okData('nudge', { path, ids: ['a'], dx: 5, dy: -5 });
    expect(edit).toMatchObject({ file: path, changed: true, done: [{ command: 'nudge' }] });
    const saved = z.object({ positions: z.record(z.string(), z.object({ x: z.number(), y: z.number() })) }).parse(JSON.parse(await readFile(path, 'utf8')));
    expect(saved.positions.a).toEqual({ x: 15, y: 15 });
  });

  it('paste inserts copied nodes at x, y', async () => {
    const path = join(dir, 'paste.json');
    await writeFile(path, JSON.stringify({ type: 'flow', nodes: [{ id: 'a', label: 'A' }], edges: [] }));
    const clip = JSON.stringify({ marker: 'open-arch-kit/nodes@1', kind: 'flow', nodes: [{ id: 'a', label: 'A' }], edges: [], boxes: { a: { x: 0, y: 0, w: 160, h: 56 } } });
    const edit = await okData('paste', { path, clip, x: 200, y: 100 });
    expect(edit).toMatchObject({ file: path, changed: true, done: [{ command: 'paste' }] });
    const saved = z.object({ nodes: z.array(z.object({ id: z.string(), label: z.string().optional() })) }).parse(JSON.parse(await readFile(path, 'utf8')));
    expect(saved.nodes).toHaveLength(2);
    expect(saved.nodes[1]).toMatchObject({ label: 'A' });
  });

  it('table_edit edits a cell of a table shape', async () => {
    const path = join(dir, 'table.json');
    const doc = { type: 'flow', nodes: [{ id: 'a', label: 'A' }], edges: [], shapes: [{ id: 't1', kind: 'table', x: 0, y: 0, rows: [['A', 'B']] }] };
    await writeFile(path, JSON.stringify(doc));
    const edit = await okData('table_edit', { path, id: 't1', op: 'set-cell', row: 0, col: 1, text: 'Z' });
    expect(edit).toMatchObject({ file: path, changed: true, done: [{ command: 'table_edit' }] });
    const saved = z.object({ shapes: z.array(z.object({ rows: z.array(z.array(z.string())) })) }).parse(JSON.parse(await readFile(path, 'utf8')));
    expect(saved.shapes[0]?.rows).toEqual([['A', 'Z']]);
  });

  it('replace swaps the whole document in file scope without a page arg', async () => {
    const path = join(dir, 'replace.json');
    await writeFile(path, JSON.stringify({ type: 'flow', nodes: [{ id: 'a', label: 'A' }], edges: [] }));
    const doc = { type: 'flow', nodes: [{ id: 'x', label: 'X' }], edges: [] };
    const edit = await okData('replace', { path, doc });
    expect(edit).toMatchObject({ file: path, changed: true, done: [{ command: 'replace' }] });
    const saved = z.object({ nodes: z.array(z.object({ id: z.string() })) }).parse(JSON.parse(await readFile(path, 'utf8')));
    expect(saved.nodes).toEqual([{ id: 'x' }]);
  });

  it('an edit that changes nothing says so', async () => {
    const path = join(dir, 'graph.json');
    expect(await okData('set_text', { path, id: 'api', text: 'Core API' })).toEqual({ file: path, changed: false, reason: expect.stringMatching(/./) });
  });

  it('canvas_edit still accepts a command op', async () => {
    const path = join(dir, 'graph.json');
    await okData('canvas_edit', { path, ops: [{ op: 'command', name: 'duplicate', args: { ids: ['user'] } }] });
    expect((await graph(path)).nodes).toHaveLength(2);
  });
});
