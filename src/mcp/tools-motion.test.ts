import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GUIDE_TOOLS_NOTE } from '../assist/guide-note.js';
import { MOTION_PRESETS } from 'oak-format/engine/model/kinds.js';
import { instructions } from './instructions.js';
import { architecturePrompt, flowchartPrompt } from './prompts.js';
import { call, text } from './test-fakes.js';
import { registerCanvasTools } from './tools-canvas.js';
import { registerCommandTools } from './tools-commands.js';
import { registerRenderTools } from './tools-render.js';
import { speakUsually } from '../i18n/request-lang.js';

speakUsually('en');

let dir = '';
let client: Client;
let tools: Tool[] = [];

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oak-mcp-motion-'));
  const server = new McpServer({ name: 'test', version: '0.0.0' });
  registerCanvasTools(server);
  registerCommandTools(server);
  registerRenderTools(server);
  const [a, b] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'tests', version: '0.0.0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  tools = (await client.listTools()).tools;
});

afterAll(async () => {
  await client.close();
  await rm(dir, { recursive: true, force: true });
});

const tool = (name: string): Tool => {
  const found = tools.find((t) => t.name === name);
  if (!found) throw new Error(`no tool ${name}`);
  return found;
};
const fields = (name: string): string[] => Object.keys(tool(name).inputSchema.properties ?? {});

describe('the tools of the movement', () => {
  it('take the fields of their command', () => {
    expect(fields('motion_define')).toEqual(expect.arrayContaining(['path', 'action', 'name', 'durationMs', 'frames', 'to', 'level', 'force']));
    expect(fields('packet_define')).toEqual(expect.arrayContaining(['path', 'action', 'name', 'packet', 'svg', 'to', 'level', 'force']));
    expect(fields('render_diagram')).toEqual(expect.arrayContaining(['formats', 'motion', 'theme', 'background', 'scale']));
    expect(tool('render_diagram').inputSchema.properties?.motion).toMatchObject({ enum: [...MOTION_PRESETS] });
  });

  it('animation_edit takes the actions of a step', () => {
    expect(fields('animation_edit')).toEqual(expect.arrayContaining(['path', 'step', 'actionPath', 'do', 'changes', 'toStep', 'by', 'lift']));
  });

  it.each<[string, string[]]>([
    ['scenario_edit', ['path', 'page', 'action', 'id', 'expect', 'steps', 'of']],
    ['tap_edit', ['path', 'action', 'on', 'hint', 'actions']],
    ['endpoint_edit', ['path', 'action', 'box', 'method', 'url', 'status']],
    ['trace_edit', ['path', 'action', 'calls', 'limitMs']],
    ['heat_set', ['path', 'metric', 'data', 'on', 'time', 'off']],
    ['dataset_edit', ['path', 'action']],
    ['body_edit', ['path', 'action']],
    ['ready_apply', ['path']],
    ['animation_edit', ['scenario', 'tap']],
    ['chart_edit', ['data', 'points', 'matrix']],
  ])('%s is a tool with its fields', (name, own) => {
    expect(fields(name)).toEqual(expect.arrayContaining(own));
  });

  it('edits a scenario of a file, and then its steps', async () => {
    const path = join(dir, 'casos.oak');
    await writeFile(path, 'flow right\na "A"\nb "B"\na -> b\n');
    const did = async (name: string, args: Record<string, unknown>): Promise<void> => {
      const res = await call(client, name, { path, ...args });
      expect(res.isError ?? false, text(res)).toBe(false);
    };
    await did('scenario_edit', { action: 'add', id: 'caido', expect: 503 });
    await did('animation_edit', { action: 'add_step', scenario: 'caido', actions: [{ do: 'hide', on: ['b'] }] });
    await did('tap_edit', { action: 'add', on: 'a', actions: [{ do: 'show', on: ['b'] }] });
    const said = await readFile(path, 'utf8');
    expect(said).toMatch(/^flow right format 3/);
    expect(said).toMatch(/scenario caido .*503[^]*hide b/);
    expect(said).toMatch(/on tap a\n {2}show b/);
  });

  it('stay small, so that an agent can carry them all', () => {
    const size = ({ description, inputSchema }: Tool): number => (description ?? '').length + JSON.stringify(inputSchema).length;
    for (const name of ['motion_define', 'packet_define', 'animation_edit']) expect(size(tool(name)), name).toBeLessThan(7000);
  });
});

describe('the words for agents', () => {
  it.each([
    ['of this computer', instructions(undefined)],
    ['of the editor online', instructions('http://oak.test')],
    ['of the guide', GUIDE_TOOLS_NOTE],
    ['of the flowchart prompt', flowchartPrompt('Compra')],
    ['of the architecture prompt', architecturePrompt('/repo')],
  ])('%s name tools that exist', (_, words) => {
    for (const name of ['motion_define', 'packet_define', 'animation_edit']) expect(words).toContain(name);
    expect(words).toContain('"animate"');
  });
});

const MOVING = `flow right format 2
motion latido 600ms
  at 0% [scale: 1]
  at 100% [scale: 1.1]
packet pedido
a "A"
b "B"
a -> b
`;

describe('validate', () => {
  const validate = async (source: string): Promise<{ failed: boolean; said: string }> => {
    const res = await call(client, 'validate', { text: source });
    return { failed: res.isError ?? false, said: text(res) };
  };

  it.each([
    ['an animation that is not there', MOVING.replace('b "B"', 'b "B" [motion: latdo]'), 7, /latido/, 'motion_define'],
    ['an action that goes where no connection is', `${MOVING}c "C"\nanimate scene\n  step : "Uno"\n    send pedido a -> c\n`, 12, /a.*c/, 'connect'],
    ['a packet that is not there', MOVING.replace('a -> b', 'a -> b [carry: pedio]'), 8, /pedido/, 'packet_define'],
  ])('names the line and the fix of %s', async (_, source, line, known, command) => {
    const { failed, said } = await validate(source);
    expect(failed).toBe(true);
    expect(said).toMatch(new RegExp(`"line":${line}\\b`));
    expect(said).toMatch(known);
    expect(said).toMatch(new RegExp(`"fixes":[^]*${command}`));
  });

  it('says what an animation by steps lasts, and nothing for a diagram that stays still', async () => {
    expect(JSON.parse((await validate('flow right\na "A"\nb "B"\na -> b\n')).said)).toEqual({ valid: true, type: 'flow' });
    const moving = JSON.parse((await validate('flow right\na "A"\nb "B"\na -> b\nanimate walkthrough\n  step a : "Uno"\n  step b : "Dos"\n')).said);
    expect(moving).toMatchObject({ valid: true, type: 'flow', plays: { preset: 'walkthrough', steps: 2, totalMs: expect.any(Number), loop: true } });
  });

  it('takes a document of pages', async () => {
    const path = join(dir, 'libro.json');
    const diagram = { type: 'flow', nodes: [{ id: 'a', label: 'A' }], edges: [] };
    await writeFile(path, JSON.stringify({ type: 'pages', title: 'Libro', pages: [{ id: 'p1', name: 'Uno', diagram }] }));
    const res = await call(client, 'validate', { path });
    expect(res.isError ?? false, text(res)).toBe(false);
    expect(JSON.parse(text(res))).toEqual({ valid: true, type: 'pages', title: 'Libro' });
  });
});
