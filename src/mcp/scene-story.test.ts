import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { JsonObject } from '../canvas-ops.js';
import { parseOak } from 'oak-format/engine/dsl/index.js';
import type { Data } from './result.js';
import { asObject } from './room-edit.js';
import { call, text } from './test-fakes.js';
import { registerCanvasTools } from './tools-canvas.js';
import { registerCommandTools } from './tools-commands.js';
import { registerFileTools } from './tools-files.js';
import { registerRenderTools } from './tools-render.js';

/** The example of the design (section 3), with the only format there is. */
const STORY = `architecture right format 2
title "Compra"

color marca "#c33c00"

style node [shadow: soft]
style .critico [fill: "#fde8e8", stroke: marca, weight: 2.5]
style .pago [color: marca, weight: 3.5, line: dashed]

motion latido 600ms
  at 0% [scale: 1]
  at 50% [scale: 1.1, ease: out]
  at 100% [scale: 1]

packet pedido "Pedido" [color: amber, size: 20]
packet recibo [color: green]

app "App" [tech: react]
api "API" [tech: nestjs, class: critico]
db "Pedidos" [tech: postgres]

app -> api : Paga [class: pago]
api -> db : Guarda

animate scene loop
  step : "Sale el pedido"
    send pedido app -> api [over: 1s]
      play latido on api
      send pedido api -> db [over: 800ms]
        set db [fill: "#e3f4e1", over: 300ms]
  step : "Vuelve el recibo" hold 2s
    send recibo db -> api -> app
`;

/** What an agent calls to make it, in order. */
const CALLS: readonly [tool: string, args: Record<string, unknown>][] = [
  ['diagram_settings', { direction: 'right', iconColor: null }],
  ['add_node', { id: 'app', label: 'App', tech: 'react' }],
  ['add_node', { id: 'api', label: 'API', tech: 'nestjs' }],
  ['add_node', { id: 'db', label: 'Pedidos', tech: 'postgres' }],
  ['connect', { from: 'app', to: 'api', label: 'Paga' }],
  ['connect', { from: 'api', to: 'db', label: 'Guarda' }],
  ['style_rule', { action: 'set_color', name: 'marca', value: '#c33c00' }],
  ['style_rule', { action: 'set_style', name: 'node', look: { shadow: 'soft' } }],
  ['style_rule', { action: 'set_style', name: '.critico', look: { fill: '#fde8e8', stroke: 'marca', weight: 2.5 } }],
  ['style_rule', { action: 'set_style', name: '.pago', look: { color: 'marca', weight: 3.5, line: 'dashed' } }],
  ['style', { ids: ['api'], class: ['critico'] }],
  ['style', { ids: ['app->api'], class: ['pago'] }],
  ['motion_define', { action: 'set', name: 'latido', durationMs: 600, frames: [{ at: 0, scale: 1 }, { at: 50, scale: 1.1, ease: 'out' }, { at: 100, scale: 1 }] }],
  ['packet_define', { action: 'set_packet', name: 'pedido', packet: { label: 'Pedido', color: 'amber', size: 20 } }],
  ['packet_define', { action: 'set_packet', name: 'recibo', packet: { color: 'green' } }],
  ['animation_edit', { action: 'set', preset: 'scene', loop: true }],
  ['animation_edit', { action: 'add_step', label: 'Sale el pedido' }],
  ['animation_edit', { action: 'add_step', label: 'Vuelve el recibo', holdMs: 2000 }],
  ['animation_edit', { action: 'add_action', step: 0, do: { do: 'send', packet: 'pedido', path: ['app', 'api'], overMs: 1000 } }],
  ['animation_edit', { action: 'add_action', step: 0, actionPath: [0, 0], do: { do: 'play', motion: 'latido', on: 'api' } }],
  ['animation_edit', { action: 'add_action', step: 0, actionPath: [0, 1], do: { do: 'send', packet: 'pedido', path: ['api', 'db'], overMs: 800, then: [{ do: 'set', on: 'db', look: { fill: '#e3f4e1' }, overMs: 300 }] } }],
  ['animation_edit', { action: 'add_action', step: 1, do: { do: 'send', packet: 'recibo', path: ['db', 'api', 'app'] } }],
];

/** The blank diagram of `diagram_create` comes with an empty list of groups. */
const storyData = (): JsonObject => ({ ...asObject(parseOak(STORY).data), zones: [] });

let dir = '';
let client: Client;

async function okData(name: string, args: Record<string, unknown>): Promise<Data> {
  const res = await call(client, name, args);
  expect(res.isError ?? false, `${name}: ${text(res)}`).toBe(false);
  return res.structuredContent ?? {};
}

async function make(format: 'oak' | 'json'): Promise<string> {
  await okData('diagram_create', { dir, type: 'architecture', name: 'compra', title: 'Compra', format, overwrite: true });
  const path = join(dir, `compra.${format}`);
  for (const [tool, args] of CALLS) await okData(tool, { path, ...args });
  return path;
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oak-mcp-story-'));
  const server = new McpServer({ name: 'test', version: '0.0.0' });
  registerCanvasTools(server);
  registerCommandTools(server);
  registerFileTools(server);
  registerRenderTools(server);
  const [a, b] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'tests', version: '0.0.0' });
  await Promise.all([server.connect(a), client.connect(b)]);
});

afterAll(async () => {
  await client.close();
  await rm(dir, { recursive: true, force: true });
});

describe('the example of the design, made only with MCP calls', () => {
  it('gives the same .oak file as writing it by hand', async () => {
    const path = await make('oak');
    const made = parseOak(await readFile(path, 'utf8'));
    expect(made.errors).toEqual([]);
    expect(made.data).toEqual(storyData());
  });

  it('gives the same diagram in a .json file', async () => {
    const path = await make('json');
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(storyData());
  });

  it('tells an agent what happens and when', async () => {
    const path = await make('oak');
    const lines = (await readFile(path, 'utf8')).split('\n');
    const at = (start: string): number => lines.findIndex((line) => line.trimStart().startsWith(start)) + 1;
    const told = await okData('explain_element', { path, id: 'animate' });
    expect(told).toMatchObject({ file: path, kind: 'animation', preset: 'scene', totalMs: 4100, loop: true });
    expect(told.steps).toMatchObject([
      {
        caption: 'Sale el pedido',
        fromMs: 0,
        toMs: 2100,
        actions: [
          { actionPath: [0], do: 'send', packet: 'pedido', path: ['app', 'api'], overMs: 1000, fromMs: 0, toMs: 1000, line: at('send pedido app') },
          { actionPath: [0, 0], do: 'play', motion: 'latido', on: 'api', fromMs: 1000, toMs: 1600, line: at('play latido') },
          { actionPath: [0, 1], do: 'send', packet: 'pedido', path: ['api', 'db'], overMs: 800, fromMs: 1000, toMs: 1800, line: at('send pedido api') },
          { actionPath: [0, 1, 0], do: 'set', on: 'db', look: { fill: '#e3f4e1' }, overMs: 300, fromMs: 1800, toMs: 2100, line: at('set db') },
        ],
      },
      { caption: 'Vuelve el recibo', fromMs: 2100, toMs: 4100 },
    ]);
    expect((await okData('explain_element', { path, id: 'api' })).actions).toContainEqual({ step: 0, actionPath: [0, 0], do: 'play', motion: 'latido', on: 'api' });
    expect((await okData('explain_element', { path, id: 'packet pedido' })).usedBy).toHaveLength(2);
  });

  it('changes, moves and takes out one action by its place', async () => {
    const path = await make('oak');
    const edit = (args: Record<string, unknown>): Promise<Data> => okData('animation_edit', { path, step: 0, ...args });
    const animation = async (): Promise<string> => (await readFile(path, 'utf8')).split('animate ')[1] ?? '';
    await edit({ action: 'update_action', actionPath: [0, 1], changes: { overMs: 500 } });
    expect(await animation()).toContain('send pedido api -> db [over: 500ms]');
    await edit({ action: 'move_action', actionPath: [0, 0], to: [1] });
    expect(await animation()).toContain('\n    play latido on api\n');
    await okData('canvas_edit', { path, ops: [{ op: 'command', name: 'animation_edit', args: { action: 'remove_action', step: 0, path: [1] } }] });
    expect(await animation()).not.toContain('play latido');
    const wrong = await call(client, 'animation_edit', { path, action: 'remove_action', step: 0, actionPath: [7] });
    expect(wrong.isError).toBe(true);
    const lost = await call(client, 'animation_edit', { path, action: 'remove_action', step: 0 });
    expect(JSON.stringify(lost)).toMatch(/animation_edit: actionPath: /);
    await edit({ action: 'add_step', label: 'Fin', actions: [{ do: 'hide', on: ['api'] }] });
    expect(await animation()).toMatch(/step : Fin\n {4}hide api/);
  });

  it('is valid, and draws as an image that stays still and as one that moves', async () => {
    const path = await make('oak');
    expect(await okData('validate', { path })).toMatchObject({ type: 'architecture', title: 'Compra', plays: { preset: 'scene', steps: 2, totalMs: 4100, loop: true } });
    await okData('render_diagram', { path, outDir: dir, formats: ['svg', 'svg-animated'], motion: 'scene', preview: false });
    const still = await readFile(join(dir, 'compra.svg'), 'utf8');
    const moving = await readFile(join(dir, 'compra.animated.svg'), 'utf8');
    expect(still).not.toContain('@keyframes oakm-');
    expect(moving).toContain('@keyframes oakm-');
  });
});
