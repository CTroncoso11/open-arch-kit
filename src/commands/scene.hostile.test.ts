import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ACTIONS_MAX, ACTION_LEVELS_MAX, ICONS_MAX } from 'oak-format/engine/model/limits.js';
import { FRAME_KEYS } from 'oak-format/engine/model/look/animated.js';
import { LOOK_LIMIT } from 'oak-format/engine/model/look/rules.js';
import { lookKeys } from 'oak-format/engine/model/look/table.js';
import type { Json, JsonObject } from 'oak-format/engine/model/model.js';
import { HOSTILE_TEXTS, ICON, NOT_A_NUMBER, NOT_A_TEXT, ODD_TEXTS, PROTOTYPE_NAMES, PULSE, everything, expectQuick, randomFrom, refusals, withValue } from 'oak-format/engine/test-utils/hostile.js';
import { COMMAND_NAMES, commandByName } from './registry.js';
import { runCommand } from './run.js';
import type { CommandCtx, CommandResult } from './types.js';

const CTX: CommandCtx = { boxes: {}, now: '2026-12-25T00:00:00.000Z', author: { name: 'Ana', agent: true } };
const NOT_FOR_PEOPLE = /\[object |undefined|function |Cannot (?:read|convert)|is not (?:a function|iterable)/;

type Args = Record<string, unknown>;
const run = (name: string, args: unknown, file: JsonObject): CommandResult => runCommand(file, { name, args }, CTX);

/** Says no with words for people, or leaves a file without a mistake. Returns whether it said no. */
function refuses(name: string, args: Args, file: JsonObject = everything()): boolean {
  const what = `${name} ${String(JSON.stringify(args)).slice(0, 300)}`;
  const { refused, doc } = run(name, args, file);
  if (refused === undefined) {
    expect(refusals(doc ?? file), what).toEqual([]);
    return false;
  }
  expect(refused, what).not.toMatch(NOT_FOR_PEOPLE);
  expect(doc, what).toBeUndefined();
  return true;
}

function refusesEach(name: string, calls: readonly Args[], file?: JsonObject): void {
  for (const args of calls) expect(refuses(name, args, file), `${name} takes ${String(JSON.stringify(args)).slice(0, 300)}`).toBe(true);
}

/** A field written by a program with JSON, which can be `__proto__`. */
const keyed = (key: string, value: Json): JsonObject => JSON.parse(`{${JSON.stringify(key)}:${JSON.stringify(value)}}`) as JsonObject;

const NOT_NAMES: readonly unknown[] = [...HOSTILE_TEXTS, ...ODD_TEXTS, ...NOT_A_TEXT, ...PROTOTYPE_NAMES.filter((name) => name !== 'constructor'), '', 'X', 'a'.repeat(41)];
/** Good names of things that the file does not have. */
const MISSING = ['constructor', 'nada'];
const NOT_LEVELS = ['archivo', '__proto__', 1, {}, []];

describe('motion_define', () => {
  const set = (more: Args): Args => ({ action: 'set', name: 'latido', ...more });

  it('takes a good animation', () => {
    expect(refuses('motion_define', set({ name: 'nuevo', ...PULSE }))).toBe(false);
    expect(refuses('motion_define', set({ name: 'constructor', ...PULSE }))).toBe(false);
  });

  it('refuses a name that is not one, and one that is not there', () => {
    refusesEach('motion_define', NOT_NAMES.flatMap((name) => [set({ name, ...PULSE }), { action: 'rename', name: 'latido', to: name }, { action: 'rename', name, to: 'otro' }, { action: 'remove', name, force: true }]));
    refusesEach('motion_define', MISSING.flatMap((name) => [set({ name, durationMs: 500 }), set({ name, frames: PULSE.frames }), { action: 'rename', name, to: 'otro' }, { action: 'remove', name, force: true }]));
    refusesEach('motion_define', ['none', 'dashes', 'dot', 'glow'].flatMap((name) => [set({ name, ...PULSE }), { action: 'rename', name: 'latido', to: name }]));
    refusesEach('motion_define', NOT_LEVELS.map((level) => set({ level, durationMs: 500 })));
  });

  it('refuses a length and points that are not good', () => {
    refusesEach('motion_define', NOT_A_NUMBER.map((durationMs) => set({ durationMs })));
    const frames = [
      ...[...NOT_A_TEXT, ...NOT_A_NUMBER].filter((value) => value !== null && !(Array.isArray(value) && value.length > 0)),
      [{}],
      [{ at: 50 }, { at: 50 }],
      ...PROTOTYPE_NAMES.filter((key) => key !== '__proto__').map((key) => [{ at: 0, ...keyed(key, 1) }]),
      ...FRAME_KEYS.flatMap((key) => [...HOSTILE_TEXTS, null, {}].map((value) => [{ at: 0, [key]: value }])),
    ];
    refusesEach('motion_define', frames.map((value) => set({ frames: value })));
  });

  it('never keeps what __proto__ holds', () => {
    const { doc } = run('motion_define', set({ frames: [JSON.parse('{"at":0,"__proto__":{"scale":3}}')] }), everything());
    expect(doc).toMatchObject({ motions: { latido: { frames: [{ at: 0 }] } } });
    expect(JSON.stringify(doc?.motions)).not.toContain('"scale":3');
  });

  it('refuses one more than the limit, and a million points, without a freeze', async () => {
    const full = withValue(everything(), ['motions'], Object.fromEntries(Array.from({ length: LOOK_LIMIT }, (_, i) => [i === 0 ? 'latido' : `m${i}`, PULSE])));
    refusesEach('motion_define', [set({ name: 'otro', ...PULSE })], full);
    await expectQuick(() => refusesEach('motion_define', [set({ frames: Array.from({ length: 1_000_000 }, (_, at) => ({ at })) }), set({ name: 'x'.repeat(1_000_000), ...PULSE })]));
  });
});

describe('packet_define', () => {
  const set = (packet: unknown, name: unknown = 'pedido'): Args => ({ action: 'set_packet', name, packet });

  it('refuses a name that is not one, and one that is not there', () => {
    refusesEach('packet_define', NOT_NAMES.flatMap((name) => [set({ size: 9 }, name), { action: 'set_icon', name, svg: ICON }]));
    refusesEach('packet_define', NOT_NAMES.flatMap((to) => [{ action: 'rename_packet', name: 'pedido', to }, { action: 'rename_icon', name: 'caja', to }]));
    refusesEach('packet_define', [...NOT_NAMES, ...MISSING].flatMap((name) => ['packet', 'icon'].flatMap((what) => [{ action: `rename_${what}`, name, to: 'otro' }, { action: `remove_${what}`, name, force: true }])));
  });

  it('refuses a look that is not good', () => {
    for (const key of ['color', 'textColor', 'shape', 'size', 'trail']) refusesEach('packet_define', [...HOSTILE_TEXTS, {}, [[]], { toString: 1, valueOf: 1 }].map((value) => set({ [key]: value })));
    refusesEach('packet_define', PROTOTYPE_NAMES.filter((key) => key !== '__proto__').map((key) => set(keyed(key, 1))));
    refusesEach('packet_define', NOT_A_NUMBER.filter((size) => size !== null).map((size) => set({ size })));
  });

  it.each([...HOSTILE_TEXTS])('keeps the text %j as it is', (label) => {
    const { doc, refused } = run('packet_define', set({ label }), everything());
    expect(refused).toBeUndefined();
    expect(doc).toMatchObject({ packets: { pedido: { label } } });
    expect(refusals(doc)).toEqual([]);
  });

  it('refuses an icon that is not a drawing, and one more than the limit', () => {
    refusesEach('packet_define', [...NOT_A_TEXT, '', 'M0 0h8', 'javascript:alert(1)', '<svg>', '<html></html>', `<svg viewBox="0 0 8 8">${' '.repeat(33 * 1024)}<path d="M0 0h8"/></svg>`].map((svg) => ({ action: 'set_icon', name: 'nuevo', svg })));
    const full = withValue(everything(), ['icons'], Object.fromEntries(Array.from({ length: ICONS_MAX }, (_, i) => [i === 0 ? 'caja' : `i${i}`, ICON])));
    refusesEach('packet_define', [{ action: 'set_icon', name: 'otro', svg: ICON }], full);
  });
});

describe('the actions of animation_edit', () => {
  const HIDE = { do: 'hide', on: ['a'] };
  const NOT_STEPS = [-1, 0.5, 3, 1e9, NaN, Infinity, '0', null, {}, []];
  const NOT_PATHS = [[], [-1], [0.5], [9], [0, 9], [0, 0, 0], [1e9], [NaN], ['0'], [[0]], 'x', 0, {}, { length: 1, 0: 0 }, Array.from({ length: 100_000 }, () => 0)];
  const BAD: readonly unknown[] = [
    ...NOT_A_TEXT,
    { do: 'nada', on: ['a'] },
    { do: 'hide' },
    { do: 'hide', on: [] },
    { do: 'hide', on: ['zzz'] },
    { do: 'play', motion: 'constructor', on: 'a' },
    { do: 'send', packet: 'constructor', path: ['a', 'b'] },
    { do: 'send', packet: 'pedido', path: ['a', 'c'] },
    { do: 'set', on: 'a', look: { fill: 'red;x' } },
    { do: 'set', on: 'a', look: {} },
    { ...HIDE, then: [{ do: 'x' }] },
    { ...HIDE, delayMs: 60_001 },
    ...['constructor', 'toString', 'valueOf'].map((key) => ({ ...HIDE, [key]: 1 })),
    { ...HIDE, then: [JSON.parse('{"do":"hide","on":["a"],"__proto__":{"delayMs":1}}')] },
  ];

  it('refuses a step or a place that is not there', () => {
    for (const step of NOT_STEPS) refusesEach('animation_edit', [{ action: 'add_action', step, do: HIDE }, { action: 'remove_action', step, path: [0] }, { action: 'update_action', step, path: [0], changes: { overMs: 5 } }]);
    for (const path of NOT_PATHS) {
      refusesEach('animation_edit', [
        { action: 'update_action', step: 0, path, changes: { delayMs: 5 } },
        { action: 'remove_action', step: 0, path },
        { action: 'move_action', step: 0, path, to: [0] },
        { action: 'indent_action', step: 0, path, by: 1 },
      ]);
    }
  });

  it('refuses an action that is not good', () => {
    refusesEach('animation_edit', BAD.map((action) => ({ action: 'add_action', step: 0, do: action })));
    refusesEach('animation_edit', [{ do: 'x' }, { on: 3 }, { packet: 'X' }, { path: ['a'] }, { nada: 1 }, { delayMs: -1 }, { packet: null }, { do: null }, { ease: 'x' }, { count: 1e9 }, { constructor: 1 }].map((changes) => ({ action: 'update_action', step: 0, path: [0], changes })));
    refusesEach('animation_edit', NOT_A_TEXT.filter((value) => typeof value !== 'object' || Array.isArray(value) || value === null).map((changes) => ({ action: 'update_action', step: 0, path: [0], changes })));
  });

  it('never keeps what __proto__ holds', () => {
    const { doc } = run('animation_edit', { action: 'add_action', step: 1, do: JSON.parse('{"do":"hide","on":["a"],"__proto__":{"delayMs":7}}') }, everything());
    expect(doc).toMatchObject({ animate: { steps: [{}, { actions: [HIDE] }, {}] } });
    expect(JSON.stringify(doc?.animate)).not.toContain('"delayMs":7');
  });

  it('never puts an action under itself, nor deeper or in a bigger number than the limits', () => {
    refusesEach('animation_edit', [{ action: 'move_action', step: 0, path: [0], to: [0, 0, 0] }, { action: 'move_action', step: 0, path: [0], to: [0, 0] }, { action: 'indent_action', step: 0, path: [0], by: 1 }, { action: 'indent_action', step: 0, path: [0], by: -1 }]);
    const chain = Array.from({ length: ACTION_LEVELS_MAX - 1 }).reduce<JsonObject>((inside) => ({ ...HIDE, then: [inside] }), HIDE);
    const deep = withValue(everything(), ['animate', 'steps', 0, 'actions'], [HIDE, chain]);
    refusesEach('animation_edit', [{ action: 'indent_action', step: 0, path: [1], by: 1 }, { action: 'move_action', step: 0, path: [0], to: [0, ...Array.from({ length: ACTION_LEVELS_MAX }, () => 0)] }], deep);
    const full = withValue(everything(), ['animate', 'steps', 0, 'actions'], Array.from({ length: ACTIONS_MAX - 1 }, () => ({ ...HIDE, overMs: 1 })));
    refusesEach('animation_edit', [{ action: 'add_action', step: 0, do: { ...HIDE, overMs: 1 } }], full);
  });
});

describe('the look of a piece and of a style', () => {
  const values: readonly unknown[] = [...HOSTILE_TEXTS, {}, [[]], { toString: 1, valueOf: 1 }, 1e308];

  it.each([['b', 'node'], ['a->b', 'edge'], ['s', 'shape']] as const)('style refuses what is not one: %s', (id, role) => {
    for (const key of lookKeys(role)) refusesEach('style', values.map((value) => ({ ids: [id], [key]: value })));
  });

  it('style_rule refuses what is not one', () => {
    for (const key of lookKeys('node')) refusesEach('style_rule', values.map((value) => ({ action: 'set_style', name: 'node', look: { [key]: value } })));
    refusesEach('style_rule', NOT_NAMES.flatMap((name) => [{ action: 'set_color', name, value: '#112233' }, { action: 'set_style', name: typeof name === 'string' ? `.${name}` : name, look: { fill: 'red' } }]));
    refusesEach('style_rule', MISSING.flatMap((name) => [{ action: 'rename_color', name, to: 'otro' }, { action: 'remove_color', name, force: true }, { action: 'remove_style', name: `.${name}`, force: true }]));
  });
});

describe('a piece with a name that every object has', () => {
  it.each(PROTOTYPE_NAMES)('%s can be a box, and its actions follow it', (name) => {
    const renamed = run('rename', { id: 'b', to: name }, everything());
    expect(renamed.refused).toBeUndefined();
    const file = renamed.doc ?? {};
    expect(refusals(file)).toEqual([]);
    expect(JSON.stringify(file.animate)).not.toContain('"b"');
    expect(refuses('rename', { id: name, to: 'b' }, file)).toBe(false);
    expect(refuses('reverse_edge', { id: `a->${name}` }, file)).toBe(false);
    expect(refuses('delete', { ids: [name] }, file)).toBe(false);
    expect(refuses('duplicate', { ids: [name] }, file)).toBe(false);
  });
});

describe('a document that somebody left broken', () => {
  const PATHS = [['motions'], ['packets'], ['icons'], ['motions', 'latido'], ['motions', 'latido', 'frames'], ['packets', 'pedido'], ['animate'], ['animate', 'steps'], ['animate', 'steps', 0], ['animate', 'steps', 0, 'actions'], ['animate', 'steps', 0, 'actions', 0]];
  const ACTION = ['animate', 'steps', 0, 'actions', 0];
  const FIELDS = [...PATHS, ...['do', 'packet', 'path', 'then', 'on'].map((key) => [...ACTION, key]), ...['do', 'on', 'look', 'motion'].flatMap((key) => [0, 1].map((i) => [...ACTION, 'then', i, key]))];
  const CALLS: [string, Args][] = [
    ['rename', { id: 'b', to: 'z' }],
    ['delete', { ids: ['b'] }],
    ['delete', { ids: ['a->b'] }],
    ['reverse_edge', { id: 'a->b' }],
    ['reconnect_edge', { id: 'a->b', end: 'to', node: 'c' }],
    ['duplicate', { ids: ['a', 'b'] }],
    ['style', { ids: ['a'], weight: 3 }],
    ['set_text', { id: 'a', text: 'Hola' }],
    ['animation_edit', { action: 'update_step', at: 1, label: 'X' }],
    ['animation_edit', { action: 'remove_step', at: 0 }],
    ['style_rule', { action: 'rename_color', name: 'marca', to: 'otro' }],
    ['style_rule', { action: 'remove_color', name: 'marca', force: true }],
  ];

  it.each(CALLS)('is edited, or refused with words for people: %s %j', (name, args) => {
    for (const path of FIELDS) {
      for (const value of [...NOT_A_TEXT, 'x', [null], [{ then: 3 }], [{ do: 'send', path: [null, {}] }]]) {
        const what = `${path.join('.')} = ${JSON.stringify(value)}`;
        const { refused } = run(name, args, withValue(everything(), path, value));
        if (refused !== undefined) expect(refused, what).not.toMatch(NOT_FOR_PEOPLE);
      }
    }
  });
});

describe('any command with any argument', () => {
  const VALUES: readonly unknown[] = [...HOSTILE_TEXTS, ...ODD_TEXTS, ...NOT_A_TEXT, ...PROTOTYPE_NAMES, 'a', 'b', 'a->b', 's', 'latido', 'pedido', 'caja', 'marca', 'file', 0, 1, 1e308, [0], [0, 0], ['a'], { size: 9 }, PULSE, [{ at: 0 }], { do: 'hide', on: ['a'] }];
  const SCENE_COMMANDS = ['motion_define', 'packet_define', 'animation_edit', 'style_rule', 'style'];

  it('answers, and never touches the objects of the program', () => {
    const random = randomFrom(4980);
    const value = (): unknown => VALUES[random(VALUES.length)];
    for (let n = 0; n < 4000; n++) {
      const command = commandByName(SCENE_COMMANDS[random(SCENE_COMMANDS.length)] ?? '');
      if (!command) throw new Error('no command');
      const args: Args = {};
      for (const key of Object.keys(command.toolShape)) if (random(3) === 0) args[key] = value();
      const { action } = command.toolShape;
      if (action instanceof z.ZodEnum) args.action = action.options[random(action.options.length)];
      refuses(command.name, args);
    }
    expect({}).not.toHaveProperty('polluted');
    expect(COMMAND_NAMES).toContain('animation_edit');
  });
});
