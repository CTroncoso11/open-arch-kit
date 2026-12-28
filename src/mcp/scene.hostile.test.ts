import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { loadSource } from '../source.js';
import { HOSTILE_TEXTS, ICON, MARK, NOT_A_NUMBER, ODD_TEXTS, PROTOTYPE_NAMES, PULSE, everything, expectQuick, refusals, withValue } from 'oak-format/engine/test-utils/hostile.js';
import { call, text } from './test-fakes.js';
import { registerCanvasTools } from './tools-canvas.js';
import { registerCommandTools } from './tools-commands.js';
import { registerFileTools } from './tools-files.js';
import { registerRenderTools } from './tools-render.js';

/* What an agent can send. The answer is an error for people and the file stays as it was, or the file is saved and is good. */

type Args = Record<string, unknown>;
const FORMATS = ['json', 'oak'] as const;
const NOT_FOR_PEOPLE = /\[object |undefined|Cannot (?:read|convert)|is not (?:a function|iterable)|Maximum call stack|not built/;

let dir = '';
let client: Client;
const start = { json: '', oak: '' };
const pathOf = (format: (typeof FORMATS)[number]): string => join(dir, `escena.${format}`);

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oak-mcp-hostile-'));
  const server = new McpServer({ name: 'test', version: '0.0.0' });
  registerCanvasTools(server);
  registerCommandTools(server);
  registerFileTools(server);
  registerRenderTools(server);
  const [a, b] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'tests', version: '0.0.0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  for (const format of FORMATS) {
    const saved = await call(client, 'diagram_save', { path: pathOf(format), spec: everything() });
    expect(saved.isError ?? false, text(saved)).toBe(false);
    start[format] = await readFile(pathOf(format), 'utf8');
  }
});

beforeEach(async () => {
  for (const format of FORMATS) await writeFile(pathOf(format), start[format]);
});

afterAll(async () => {
  await client.close();
  await rm(dir, { recursive: true, force: true });
});

const saved = async (format: (typeof FORMATS)[number]): Promise<JsonObject> => {
  const { data, errors } = loadSource(await readFile(pathOf(format), 'utf8'), format);
  expect(errors).toEqual([]);
  expect(refusals(data)).toEqual([]);
  return data as JsonObject;
};

/** Returns whether the tool said no. */
async function refuses(tool: string, args: Args, format: (typeof FORMATS)[number] = 'json'): Promise<boolean> {
  const what = `${tool} ${String(JSON.stringify(args)).slice(0, 300)}`;
  const answer = await call(client, tool, { path: pathOf(format), ...args });
  if (!answer.isError) {
    await saved(format);
    return false;
  }
  expect(text(answer), what).not.toMatch(NOT_FOR_PEOPLE);
  expect(await readFile(pathOf(format), 'utf8'), what).toBe(start[format]);
  return true;
}

describe.each(FORMATS)('a hostile text in a .%s', (format) => {
  it.each([...HOSTILE_TEXTS])('%j is saved as it is', async (label) => {
    const calls: [string, Args][] = [
      ['packet_define', { action: 'set_packet', name: 'pedido', packet: { label } }],
      ['animation_edit', { action: 'update_step', at: 0, label }],
      ['set_text', { id: 'a', text: label }],
    ];
    for (const [tool, args] of calls) expect(await refuses(tool, args, format), tool).toBe(false);
    const { packets, animate, nodes } = await saved(format);
    expect(packets).toMatchObject({ pedido: { label } });
    expect(animate).toMatchObject({ steps: [{ label }, {}, {}] });
    expect(nodes).toMatchObject([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
    expect(JSON.stringify(nodes)).toContain(MARK);
  });

  it('is saved, or refused, when it has characters that nobody can see', async () => {
    for (const label of ODD_TEXTS) {
      await refuses('packet_define', { action: 'set_packet', name: 'pedido', packet: { label } }, format);
      await refuses('diagram_save', { spec: withValue(everything(), ['packets', 'pedido', 'label'], label) }, format);
      await writeFile(pathOf(format), start[format]);
    }
  });
});

describe('something bad in the arguments', () => {
  const BAD_NAMES = [...HOSTILE_TEXTS, ...ODD_TEXTS, ...PROTOTYPE_NAMES.filter((name) => name !== 'constructor'), '', 'X', 'x'.repeat(41)];
  const HIDE = { do: 'hide', on: ['a'] };
  const FIRST = { step: 0, actionPath: [0] };
  const EACH: readonly [string, readonly Args[]][] = [
    ['motion_define', [
      ...BAD_NAMES.flatMap((name) => [{ action: 'set', name, ...PULSE }, { action: 'rename', name: 'latido', to: name }, { action: 'remove', name, force: true }]),
      ...NOT_A_NUMBER.map((durationMs) => ({ action: 'set', name: 'nuevo', ...PULSE, durationMs })),
      ...[...HOSTILE_TEXTS, 1e308, null, {}].map((scale) => ({ action: 'set', name: 'latido', frames: [{ at: 0, scale }] })),
      ...HOSTILE_TEXTS.map((ease) => ({ action: 'set', name: 'latido', frames: [{ at: 0, ease }] })),
      { action: 'set', name: 'latido', frames: [{ at: 0, ease: [0, 1e308, 1, 0] }] },
      { action: 'nada', name: 'latido' },
    ]],
    ['packet_define', [
      ...BAD_NAMES.flatMap((name) => [{ action: 'set_packet', name, packet: {} }, { action: 'set_icon', name, svg: ICON }, { action: 'rename_icon', name: 'caja', to: name }]),
      ...['color', 'textColor', 'shape', 'icon'].flatMap((key) => HOSTILE_TEXTS.map((value) => ({ action: 'set_packet', name: 'pedido', packet: { [key]: value } }))),
      ...NOT_A_NUMBER.filter((size) => typeof size !== 'number' || Number.isFinite(size)).filter((size) => size !== null && !(size === '' || (Array.isArray(size) && size.length === 0))).map((size) => ({ action: 'set_packet', name: 'pedido', packet: { size } })),
      ...HOSTILE_TEXTS.map((svg) => ({ action: 'set_icon', name: 'caja', svg })),
      { action: 'set_icon', name: 'caja', svg: `<svg viewBox="0 0 8 8"><script>${MARK}</script></svg>` },
      { action: 'set_icon', name: 'caja', svg: `<!DOCTYPE svg [<!ENTITY a "${MARK}">]><svg viewBox="0 0 8 8"><path d="M0 0h8"/>&a;</svg>` },
    ]],
    ['animation_edit', [
      ...[...HOSTILE_TEXTS, ...PROTOTYPE_NAMES].flatMap((id) => [
        { action: 'add_action', step: 0, do: { do: 'send', packet: 'pedido', path: ['a', id] } },
        { action: 'add_action', step: 0, do: { do: 'play', motion: 'latido', on: id } },
        { action: 'add_action', step: 0, do: { do: 'play', motion: id, on: 'a' } },
        { action: 'add_action', step: 0, do: { do: 'show', on: [{ from: 'a', to: id }] } },
        { action: 'add_action', step: 0, do: { do: 'set', on: 'a', look: { fill: id } } },
        { action: 'update_action', ...FIRST, changes: { do: id } },
      ]),
      ...[-1, 0.5, 1e308, '1', {}].flatMap((n) => [{ action: 'update_action', ...FIRST, changes: { count: n } }, { action: 'remove_action', step: n, actionPath: [0] }, { action: 'remove_action', step: 0, actionPath: [n] }]),
      { action: 'move_action', ...FIRST, to: [0, 0] },
      { action: 'add_action', step: 0, do: Array.from({ length: 12 }).reduce<JsonObject>((inside) => ({ ...HIDE, then: [inside] }), HIDE) },
    ]],
    ['style', ['fill', 'fillTo', 'dash', 'shadowColor', 'motion'].flatMap((key) => HOSTILE_TEXTS.map((value) => ({ ids: ['a'], [key]: value })))],
    ['style', ['carry', 'head', 'headSize', 'motion'].flatMap((key) => HOSTILE_TEXTS.map((value) => ({ ids: ['a->b'], [key]: value })))],
  ];

  it.each(EACH)('%s says no, and the file stays as it was', async (tool, calls) => {
    for (const args of calls) expect(await refuses(tool, args), `${tool} takes ${JSON.stringify(args).slice(0, 300)}`).toBe(true);
  });
});

describe('a file that an agent writes', () => {
  const BAD: readonly [string, JsonObject][] = [
    ['a name of an animation', withValue(everything(), ['motions', HOSTILE_TEXTS[2]], PULSE)],
    ['__proto__ as a packet', withValue(everything(), ['packets', '__proto__'], { size: 9 })],
    ['a colour of a point', withValue(everything(), ['motions', 'latido', 'frames', 1, 'fill'], HOSTILE_TEXTS[8])],
    ['a piece that is not there', withValue(everything(), ['animate', 'steps', 0, 'actions', 0, 'path'], ['a', 'constructor'])],
    ['an icon with a script', withValue(everything(), ['icons', 'caja'], `<svg onload="${MARK}"><script>${MARK}</script></svg>`)],
    ['a number out of its limits', withValue(everything(), ['animate', 'steps', 0, 'actions', 0, 'count'], 1e308)],
  ];

  it.each(BAD)('is not saved with a mistake: %s', async (_name, spec) => {
    expect(await refuses('diagram_save', { spec })).toBe(true);
    expect(await refuses('diagram_save', { text: JSON.stringify(spec) })).toBe(true);
    expect(await refuses('canvas_edit', { ops: [{ op: 'replace', text: JSON.stringify(spec) }] })).toBe(true);
    const checked = await call(client, 'validate', { text: JSON.stringify(spec) });
    expect(checked.isError, text(checked)).toBe(true);
    expect(text(checked)).not.toMatch(NOT_FOR_PEOPLE);
  });

  it('cannot reach the objects of the program with the raw edits', async () => {
    const keyed = JSON.parse('{"__proto__":{"polluted":1}}') as JsonObject;
    for (const id of ['.', 'a', 'motions.latido', 'motions', 'packets.__proto__', 'motions.constructor', 'constructor.prototype', '__proto__']) {
      await refuses('canvas_edit', { ops: [{ op: 'set', id, fields: { ...keyed, constructor: { prototype: { polluted: 1 } } } }] });
      await refuses('canvas_edit', { ops: [{ op: 'add', to: id, item: keyed }] });
      await writeFile(pathOf('json'), start.json);
    }
    expect({}).not.toHaveProperty('polluted');
  });

  it.each<[string, () => Args]>([
    ['a list 100,000 levels deep', () => ({ text: `{"type":"flow","format":2,"nodes":${'['.repeat(100_000)}${']'.repeat(100_000)}}` })],
    ['actions 2,000 levels deep', () => ({ text: JSON.stringify(everything()).replace('"actions":[', `"actions":[${'{"do":"hide","on":["a"],"then":['.repeat(2000)}${']}'.repeat(2000)},`) })],
    ['brackets that nobody closes', () => ({ text: '['.repeat(1_000_000) })],
    ['20,000 packets', () => ({ spec: withValue(everything(), ['packets'], Object.fromEntries(Array.from({ length: 20_000 }, (_, i) => [`p${i}`, { size: 9 }]))) })],
    ['20,000 actions', () => ({ spec: withValue(everything(), ['animate', 'steps', 0, 'actions'], Array.from({ length: 20_000 }, () => ({ do: 'hide', on: ['a'] }))) })],
    ['a name of a million letters', () => ({ spec: withValue(everything(), ['motions', 'x'.repeat(1_000_000)], PULSE) })],
    ['a text with a word of a million letters', () => ({ text: `flow format 2\npacket p [color: ${'x'.repeat(1_000_000)}]\na\n` })],
  ])('is answered without a freeze: %s', async (_name, make) => {
    const args = make();
    expect(await expectQuick(() => refuses('diagram_save', args), 10_000)).toBe(true);
  });
});
