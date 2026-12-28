import { describe, expect, it } from 'vitest';
import { parseOak, toOak } from 'oak-format/engine/dsl/index.js';
import { stepsOf, type JsonObject } from '../model/index.js';
import { ACTIONS_MAX, ACTION_LEVELS_MAX } from 'oak-format/engine/model/limits.js';
import type { Action } from 'oak-format/engine/model/scene/data.js';
import { changed, runOn, sound } from '../test-utils/commands.js';
import type { ActionEditArgs } from './scene-args.js';
import type { CommandResult } from './types.js';

const edit = (doc: JsonObject, args: ActionEditArgs, page?: string): CommandResult => runOn(doc, 'animation_edit', args, page);
const hide = (id: string, ...then: Action[]): Action => ({ do: 'hide', on: [id], ...(then.length > 0 ? { then } : {}) });

const flow = (...steps: JsonObject[]): JsonObject => ({
  type: 'flow',
  format: 2,
  motions: { latido: { durationMs: 600, frames: [{ at: 0, scale: 1 }, { at: 50, scale: 1.1 }] } },
  packets: { pedido: { color: 'amber' }, recibo: {} },
  nodes: ['a', 'b', 'c', 'd'].map((id) => ({ id, label: id.toUpperCase() })),
  edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }],
  ...(steps.length > 0 ? { animate: { steps } } : {}),
});
/** One after another, with `b` waiting for `a`. */
const TREE: Action[] = [hide('a', hide('b')), hide('c'), hide('d')];
const DOC = flow({ actions: TREE }, { label: 'Fin' });
const actions = (result: CommandResult, step = 0): unknown => stepsOf(sound(result))[step]?.actions;

describe('add_action', () => {
  const SEND: Action = { do: 'send', packet: 'pedido', path: ['a', 'b', 'c'], overMs: 1000 };

  it('puts it at the end of the step, or in a place, and under another action', () => {
    const added = edit(DOC, { action: 'add_action', step: 0, do: SEND });
    expect(actions(added)).toEqual([...TREE, SEND]);
    expect(added).toMatchObject({ touched: ['a', 'b', 'c'], summary: 'agrega la acción [3] en el paso 0' });
    expect(actions(edit(DOC, { action: 'add_action', step: 0, path: [0], do: SEND }))).toEqual([SEND, ...TREE]);
    expect(actions(edit(DOC, { action: 'add_action', step: 0, path: [0, 1], do: SEND }))).toEqual([hide('a', hide('b'), SEND), hide('c'), hide('d')]);
    expect(actions(edit(DOC, { action: 'add_action', step: 0, path: [1, 0], do: SEND }))).toEqual([hide('a', hide('b')), hide('c', SEND), hide('d')]);
    expect(actions(edit(DOC, { action: 'add_action', step: 1, do: hide('a') }), 1)).toEqual([hide('a')]);
  });

  it('writes the format in a file that had none', () => {
    const { format: _format, motions: _motions, packets: _packets, ...old } = flow({ ids: ['a'] });
    const doc = sound(edit(old, { action: 'add_action', step: 0, do: hide('b') }));
    expect(doc.format).toBe(2);
    expect(stepsOf(doc)).toEqual([{ ids: ['a'], actions: [hide('b')] }]);
  });

  it.each<[string, ActionEditArgs, RegExp]>([
    ['a step that is not there', { action: 'add_action', step: 5, do: SEND }, /paso 5: van de 0 a 1/],
    ['a place that is not there', { action: 'add_action', step: 0, path: [4], do: SEND }, /lugar \[4\].*paso 0/],
    ['a place under nothing', { action: 'add_action', step: 0, path: [7, 0], do: SEND }, /lugar \[7, 0\]/],
    ['a packet that is not there', { action: 'add_action', step: 0, do: { ...SEND, packet: 'pedidos' } }, /no existe el paquete "pedidos"\. ¿.*pedido/],
    ['two boxes without a connection', { action: 'add_action', step: 0, do: { ...SEND, path: ['a', 'c'] } }, /conexión entre "a" y "c"/],
    ['a colour that is not there, also under another action', { action: 'add_action', step: 0, do: hide('a', { do: 'set', on: 'b', look: { fill: 'marca' } }) }, /no existe el color "marca"/],
    ['an own movement of Oak', { action: 'add_action', step: 0, do: { do: 'play', motion: 'dot', on: 'a' } }, /ya es un movimiento de Oak/],
    ['a round that is too long', { action: 'add_action', step: 0, do: { ...SEND, overMs: 60_000, delayMs: 1000 } }, /hasta 60 segundos/],
  ])('refuses %s', (_, args, why) => {
    expect(edit(DOC, args).refused).toMatch(/^animation_edit: /);
    expect(edit(DOC, args).refused).toMatch(why);
  });

  it('refuses one more than the limit, and one level more', () => {
    const full = flow({ actions: Array.from({ length: ACTIONS_MAX }, () => hide('a')) });
    expect(edit(full, { action: 'add_action', step: 0, do: hide('a') }).refused).toMatch(/hasta 200 acciones/);
    const deep = Array.from({ length: ACTION_LEVELS_MAX - 1 }).reduce<Action>((under) => hide('a', under), hide('a'));
    expect(edit(flow({ actions: [deep] }), { action: 'add_action', step: 0, path: Array.from({ length: ACTION_LEVELS_MAX + 1 }, () => 0), do: hide('a') }).refused).toMatch(/hasta 8 niveles/);
  });

  it('works in a page with what its file shares', () => {
    const { format, packets, motions, ...page } = flow({ label: 'Uno' });
    const file: JsonObject = { type: 'pages', format: format ?? 2, packets: packets ?? {}, motions: motions ?? {}, pages: [{ id: 'p', name: 'P', diagram: page }] };
    const doc = sound(edit(file, { action: 'add_action', step: 0, do: SEND }, 'p'));
    expect(doc.pages).toMatchObject([{ diagram: { animate: { steps: [{ actions: [SEND] }] } } }]);
    expect(edit(file, { action: 'add_action', step: 0, do: { ...SEND, packet: 'x' } }, 'p').refused).toMatch(/no existe el paquete "x"/);
  });
});

describe('update_action', () => {
  const change = (action: Action, changes: Record<string, unknown>): unknown => {
    const doc = sound(runOn(flow({ actions: [action] }), 'animation_edit', { action: 'update_action', step: 0, path: [0], changes }));
    const [first] = stepsOf(doc)[0]?.actions as unknown[];
    return first;
  };
  const SEND: Action = { do: 'send', packet: 'pedido', path: ['a', 'b'], overMs: 500, ease: 'in', delayMs: 100, then: [hide('a')] };

  it('changes only what it is given, and null takes an option out', () => {
    expect(change(SEND, { overMs: 900, ease: null })).toEqual({ do: 'send', packet: 'pedido', path: ['a', 'b'], overMs: 900, delayMs: 100, then: [hide('a')] });
    expect(actions(edit(DOC, { action: 'update_action', step: 0, path: [0, 0], changes: { on: ['c'], with: 'fade' } }))).toEqual([hide('a', { ...hide('c'), with: 'fade' } as Action), hide('c'), hide('d')]);
  });

  it('keeps what the new kind also has, and what is under it', () => {
    expect(change(SEND, { do: 'show', on: ['b'] })).toEqual({ do: 'show', on: ['b'], overMs: 500, ease: 'in', delayMs: 100, then: [hide('a')] });
    expect(change({ do: 'play', motion: 'latido', on: 'b', times: 3, overMs: 800 }, { do: 'hide' })).toEqual({ do: 'hide', on: ['b'], overMs: 800 });
    expect(change({ do: 'show', on: [{ from: 'a', to: 'b' }, 'c'], with: 'draw', ease: 'in' }, { do: 'set', look: { weight: 3 } })).toEqual({ do: 'set', on: { from: 'a', to: 'b' }, look: { weight: 3 }, ease: 'in' });
    expect(change({ do: 'set', on: 'b', look: { x: 9 }, overMs: 50 }, { do: 'play', motion: 'latido' })).toEqual({ do: 'play', motion: 'latido', on: 'b' });
  });

  it.each<[string, Record<string, unknown>, RegExp]>([
    ['nothing', {}, /al menos una opción/],
    ['a new kind without what it needs', { do: 'play' }, /nombre ""|on: /],
    ['a kind that is not one', { do: 'volar' }, /send, play, set, show, hide/],
    ['what it needs', { packet: null }, /nombre ""/],
    ['an option of another kind', { times: 3 }, /"times" no va aquí/],
    ['a name that is not there', { packet: 'nadie' }, /no existe el paquete "nadie"/],
  ])('refuses %s', (_, changes, why) => {
    expect(runOn(flow({ actions: [SEND] }), 'animation_edit', { action: 'update_action', step: 0, path: [0], changes }).refused).toMatch(why);
  });

  it('says so when nothing changes, and does not blame it for what was wrong before', () => {
    expect(edit(DOC, { action: 'update_action', step: 0, path: [1], changes: { on: ['c'] } })).toMatchObject({ touched: [], summary: expect.stringMatching(/^Sin cambios/) });
    const old = flow({ actions: [{ do: 'send', packet: 'nadie', path: ['a', 'b'] }, hide('c')] });
    expect(stepsOf(changed(edit(old, { action: 'update_action', step: 0, path: [0], changes: { overMs: 700 } })))[0]?.actions).toMatchObject([{ packet: 'nadie', overMs: 700 }, {}]);
  });
});

describe('move_action, indent_action and remove_action', () => {
  it('moves it with all that is under it, to a place counted without it', () => {
    const moved = edit(DOC, { action: 'move_action', step: 0, path: [0], to: [2] });
    expect(actions(moved)).toEqual([hide('c'), hide('d'), hide('a', hide('b'))]);
    expect(moved.summary).toBe('mueve la acción [0] del paso 0 a [2] del paso 0');
    expect(actions(edit(DOC, { action: 'move_action', step: 0, path: [0], to: [0, 0] }))).toEqual([hide('c', hide('a', hide('b'))), hide('d')]);
    expect(actions(edit(DOC, { action: 'move_action', step: 0, path: [0, 0], to: [0] }))).toEqual([hide('b'), hide('a'), hide('c'), hide('d')]);
  });

  it('moves it to another step, and the step that is left with nothing goes away', () => {
    const doc = sound(edit(DOC, { action: 'move_action', step: 0, path: [0], toStep: 1, to: [0] }));
    expect(stepsOf(doc)).toEqual([{ actions: [hide('c'), hide('d')] }, { label: 'Fin', actions: [hide('a', hide('b'))] }]);
    const alone = flow({ actions: [hide('a')] }, { label: 'Fin' });
    expect(stepsOf(sound(edit(alone, { action: 'move_action', step: 0, path: [0], toStep: 1, to: [0] })))).toEqual([{ label: 'Fin', actions: [hide('a')] }]);
    expect(edit(DOC, { action: 'move_action', step: 0, path: [0], toStep: 4, to: [0] }).refused).toMatch(/paso 4/);
    expect(edit(DOC, { action: 'move_action', step: 0, path: [0], toStep: 1, to: [1] }).refused).toMatch(/lugar \[1\].*paso 1/);
    expect(edit(DOC, { action: 'move_action', step: 0, path: [9], to: [0] }).refused).toMatch(/acción \[9\] en el paso 0/);
  });

  it('puts it under the one above, and takes it out again', () => {
    const deeper = edit(DOC, { action: 'indent_action', step: 0, path: [1], by: 1 });
    expect(actions(deeper)).toEqual([hide('a', hide('b'), hide('c')), hide('d')]);
    expect(actions(edit(changed(deeper), { action: 'indent_action', step: 0, path: [0, 1], by: -1 }))).toEqual(TREE);
    expect(edit(DOC, { action: 'indent_action', step: 0, path: [0], by: 1 }).refused).toMatch(/acción arriba/);
    expect(edit(DOC, { action: 'indent_action', step: 0, path: [0], by: -1 }).refused).toMatch(/primer nivel/);
  });

  it('takes it out with all that is under it, or only it', () => {
    expect(actions(edit(DOC, { action: 'remove_action', step: 0, path: [0] }))).toEqual([hide('c'), hide('d')]);
    expect(actions(edit(DOC, { action: 'remove_action', step: 0, path: [0], lift: true }))).toEqual([hide('b'), hide('c'), hide('d')]);
    expect(actions(edit(DOC, { action: 'remove_action', step: 0, path: [0, 0] }))).toEqual([hide('a'), hide('c'), hide('d')]);
    expect(sound(edit(flow({ actions: [hide('a')] }), { action: 'remove_action', step: 0, path: [0] }))).not.toHaveProperty('animate');
    expect(stepsOf(sound(edit(flow({ label: 'Uno', actions: [hide('a')] }), { action: 'remove_action', step: 0, path: [0] })))).toEqual([{ label: 'Uno' }]);
  });
});

describe('the steps with actions', () => {
  it('a step can be only a text, and keeps its actions when the rest changes', () => {
    const doc = sound(runOn(flow(), 'animation_edit', { action: 'add_step', label: 'Sale el pedido' }));
    expect(stepsOf(doc)).toEqual([{ label: 'Sale el pedido' }]);
    const step = (args: JsonObject): JsonObject | undefined => stepsOf(sound(runOn(flow({ ids: ['a'], actions: TREE as JsonObject[] }), 'animation_edit', { action: 'update_step', at: 0, ...args })))[0];
    expect(step({ ids: [] })).toEqual({ actions: TREE });
    expect(step({ ids: ['b'], label: 'Va', holdMs: 700 })).toEqual({ ids: ['b'], label: 'Va', holdMs: 700, actions: TREE });
    expect(runOn(doc, 'animation_edit', { action: 'update_step', at: 0, label: null }).refused).toMatch(/elementos, acciones o un texto/);
    expect(runOn(flow(), 'animation_edit', { action: 'add_step', holdMs: 500 }).refused).toMatch(/elementos, acciones o un texto/);
  });

  it('takes the whole list of actions of a step, and refuses it when it is wrong', () => {
    const step = (args: JsonObject): JsonObject | undefined => stepsOf(sound(runOn(flow({ ids: ['a'], actions: [hide('b')] }), 'animation_edit', args)))[0];
    expect(step({ action: 'add_step', at: 0, label: 'Uno', actions: [hide('a')] })).toEqual({ label: 'Uno', actions: [hide('a')] });
    expect(step({ action: 'add_step', at: 0, actions: [hide('a')] })).toEqual({ actions: [hide('a')] });
    expect(step({ action: 'update_step', at: 0, actions: [hide('a'), hide('b')] })).toEqual({ ids: ['a'], actions: [hide('a'), hide('b')] });
    expect(step({ action: 'update_step', at: 0, actions: null })).toEqual({ ids: ['a'] });
    expect(runOn(flow(), 'animation_edit', { action: 'add_step', label: 'Uno', actions: [{ do: 'hide' }] }).refused).toMatch(/actions\.0\.on/);
    expect(runOn(flow(), 'animation_edit', { action: 'add_step', label: 'Uno', actions: [hide('nadie')] }).refused).toMatch(/nadie/);
  });

  it('writes the format for a preset or a step that came with it', () => {
    const { format: _format, motions: _motions, packets: _packets, ...old } = flow({ ids: ['a'] });
    expect(sound(runOn(old, 'animation_edit', { action: 'set', preset: 'scene' })).format).toBe(2);
    expect(sound(runOn(old, 'animation_edit', { action: 'add_step', label: 'Uno' })).format).toBe(2);
    expect(sound(runOn(old, 'animation_edit', { action: 'add_step', ids: ['b'] }))).not.toHaveProperty('format');
  });

  it('refuses times that make the round too long', () => {
    expect(runOn(DOC, 'animation_edit', { action: 'set', durationMs: 90_000 }).refused).toMatch(/hasta 60 segundos/);
    expect(runOn(DOC, 'animation_edit', { action: 'update_step', at: 1, holdMs: 60_000 }).refused).toMatch(/hasta 60 segundos/);
    expect(runOn(flow({ ids: ['a'] }), 'animation_edit', { action: 'set', durationMs: 90_000 }).refused).toBeUndefined();
  });

  it('follows what the document loses, and the summary says how many actions went away', () => {
    const doc = flow({ label: 'Uno', actions: [{ do: 'send', packet: 'pedido', path: ['a', 'b'], then: [hide('c')] }, hide('b')] as JsonObject[] });
    const gone = runOn(doc, 'delete', { ids: ['b'] });
    expect(stepsOf(sound(gone))).toEqual([{ label: 'Uno', actions: [hide('c')] }]);
    expect(gone.summary).toBe('borra b (quita 2 acciones que ya no tenían qué hacer)');
    expect(runOn(doc, 'delete', { ids: ['d'] }).summary).toBe('borra d');
    expect(stepsOf(sound(runOn(doc, 'rename', { id: 'b', to: 'x' })))[0]?.actions).toEqual([{ do: 'send', packet: 'pedido', path: ['a', 'x'], then: [hide('c')] }, hide('x')]);
  });

  it('is the same after writing it as .oak', () => {
    const doc = sound(edit(DOC, { action: 'add_action', step: 0, path: [0, 0], do: { do: 'set', on: { from: 'a', to: 'b' }, look: { color: 'red', dash: [4, 2] }, overMs: 300 } }));
    expect(parseOak(toOak(doc)).data).toEqual(doc);
  });
});
