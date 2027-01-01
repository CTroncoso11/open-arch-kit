import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openText } from './all-problems.js';
import { call, connectClient, text } from './test-fakes.js';
import { registerCanvasTools } from './tools-canvas.js';
import { registerFileTools } from './tools-files.js';
import { registerRenderTools } from './tools-render.js';
import { speakUsually } from '../i18n/request-lang.js';

speakUsually('en');

const TWO_WRONG = 'architecture\napi "API" [fil: #ff0000]\napi -> nada : x';
const BOTH = [
  expect.objectContaining({ line: 2, col: 12, message: expect.stringMatching(/“fil”.*→.*`fill`/) }),
  expect.objectContaining({ line: 3, col: 8, message: expect.stringMatching(/"nada".*→.*`nada "Nada"`/) }),
];
const GOOD = 'architecture\n\napi "API"\n';

let dir = '';
let client: Client;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oak-mcp-problems-'));
  const server = new McpServer({ name: 'test', version: '0.0.0' });
  registerRenderTools(server);
  registerFileTools(server);
  registerCanvasTools(server);
  client = await connectClient(server);
});

afterAll(async () => {
  await client.close();
  await rm(dir, { recursive: true, force: true });
});

interface Refusal {
  code: string;
  message?: string;
  problems?: { line?: number; col?: number; path?: string; message: string }[];
  moreProblems?: number;
  fixes?: string[];
}

async function refusal(name: string, args: Record<string, unknown>): Promise<Refusal> {
  const res = await call(client, name, args);
  expect(res.isError, text(res)).toBe(true);
  return (JSON.parse(text(res)) as { error: Refusal }).error;
}

describe('a refused diagram tells all its problems', () => {
  it('validate gives each one with its line and what puts it right', async () => {
    expect(await refusal('validate', { text: TWO_WRONG })).toMatchObject({ problems: BOTH });
  });

  it('canvas_edit and diagram_save do too, and leave the file as it was', async () => {
    const path = join(dir, 'api.oak');
    await writeFile(path, GOOD);
    expect(await refusal('canvas_edit', { path, ops: [{ op: 'replace', text: TWO_WRONG }] })).toMatchObject({ problems: BOTH });
    expect(await refusal('diagram_save', { path, text: TWO_WRONG })).toMatchObject({ problems: BOTH });
    expect(await refusal('diagram_save', { path, ops: [{ op: 'replace', text: TWO_WRONG }] })).toMatchObject({ problems: BOTH });
    expect(await readFile(path, 'utf8')).toBe(GOOD);
  });

  it('diagram_save with data keeps the format of the .json that it changes', async () => {
    const path = join(dir, 'hand.json');
    const byHand = '{ "type":"flow",\n\n\t"nodes": [ {"id":"a",  "label":"A"} ],\n\t"edges": [ ] }';
    await writeFile(path, byHand);
    const res = await call(client, 'diagram_save', { path, spec: { type: 'flow', nodes: [{ id: 'a', label: 'B' }], edges: [] } });
    expect(res.isError ?? false, text(res)).toBe(false);
    expect(await readFile(path, 'utf8')).toBe(byHand.replace('"A"', '"B"'));
  });

  it('a document kept as .oak takes JSON too, which is how an agent reads it', async () => {
    const path = join(dir, 'json.oak');
    await writeFile(path, GOOD);
    const replace = (text: string): Record<string, unknown> => ({ path, ops: [{ op: 'replace', text }] });
    expect(await refusal('canvas_edit', replace('{\n "type": "flow",\n "nodes": [{"id": "a"}],\n "edges": [{"from": "a", "to": "z"}]\n}'))).toMatchObject({ problems: [expect.objectContaining({ line: 4, message: expect.stringContaining('"z"') })] });
    const res = await call(client, 'canvas_edit', replace('{"type": "flow", "nodes": [{"id": "a", "label": "A"}], "edges": []}'));
    expect(res.isError ?? false, text(res)).toBe(false);
    expect(await readFile(path, 'utf8')).toMatch(/^flow\n/);
  });

  it('a syntax error does not hide the others', async () => {
    const { problems = [] } = await refusal('validate', { text: 'flow\n\na "A" [\nb "B"\nb -> nadie\n' });
    expect(problems.filter((problem) => problem.line !== undefined && problem.col !== undefined).length).toBeGreaterThan(1);
  });

  it('a diagram given as data has paths and no lines, because the agent has no text', async () => {
    const spec = { type: 'flow', direction: 'sideways', nodes: [{ id: 'a' }], edges: [{ from: 'a', to: 'z' }] };
    const { problems = [] } = await refusal('validate', { spec });
    expect(problems.map(({ path }) => path)).toEqual(['direction', 'edges.0.to']);
    expect(problems[1]?.message).toContain('"z"');
    for (const problem of problems) expect(problem).not.toHaveProperty('line');
  });

  it('what a drawing leaves out with a notice also stops a file, and the fix of its kind is still told', async () => {
    const { problems = [], fixes = [] } = await refusal('validate', { text: 'flow format 2\n\na "A" [class: nope]\nb "B" [class: otra]\n' });
    expect(problems.map(({ line }) => line)).toEqual([3, 4]);
    expect(problems[0]?.message).toContain('nope');
    expect(problems[1]?.message).toContain('otra');
    expect(fixes).toContainEqual(expect.stringMatching(/^Style: .*style_rule/));
  });

  it('keeps the message of the reader when the analysis knows less', () => {
    expect(() => openText('git graph\n', 'x.oak')).toThrow(/x\.oak:1:1 .*first line/i);
  });

  it('cuts a text that is all wrong', () => {
    const lines = Array.from({ length: 90 }, (_, i) => `a -> nada${i}`).join('\n');
    let said = '';
    try {
      openText(`flow\n\na "A"\n${lines}\n`, 'x.oak').check(() => {
        throw new Error('no se puede dibujar');
      });
    } catch (err) {
      said = err instanceof Error ? err.message : '';
    }
    expect(said.split('\n').length).toBeLessThanOrEqual(41);
    expect(said).toMatch(/… and \d+ more problems\.$/);
  });

  it('a format that is only read keeps its own errors', async () => {
    const refused = await refusal('validate', { text: '{"type":"excalidraw","version":2,"elements":7}' });
    expect(refused.message ?? refused.problems?.[0]?.message).toBeTruthy();
  });

  it('an action is found by actionPath in a command too', async () => {
    const path = join(dir, 'pasos.oak');
    await writeFile(path, 'flow format 2\n\na "A"\nb "B"\na -> b\n');
    const command = (args: Record<string, unknown>): Record<string, unknown> => ({ op: 'command', name: 'animation_edit', args });
    const ops = [command({ action: 'add_step', label: 'Uno' }), command({ action: 'add_action', step: 0, do: { do: 'hide', on: ['b'] } }), command({ action: 'remove_action', step: 0, actionPath: [0] })];
    const res = await call(client, 'canvas_edit', { path, ops });
    expect(res.isError ?? false, text(res)).toBe(false);
    expect(await readFile(path, 'utf8')).not.toContain('hide');
  });
});
