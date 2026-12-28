// @vitest-environment jsdom
import type { JsonObject } from 'oak-sync';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { canRead } from 'oak-format/engine/read-diagram.js';
import { runCommands } from '../../../src/commands/index.ts';
import { closeTabs, exchange, model, openTab, seedOf, type Tab } from '../test/tabs';
import { SOURCE_QUIET_MS } from './binding';

const SEND: JsonObject = { do: 'send', packet: 'pedido', path: ['a', 'b'] };
const PLAY: JsonObject = { do: 'play', motion: 'latido', on: 'b' };
const FILE: JsonObject = {
  type: 'flow',
  format: 2,
  nodes: [{ id: 'a', label: 'App' }, { id: 'b', label: 'API' }],
  edges: [{ from: 'a', to: 'b' }],
  motions: { latido: { durationMs: 600, frames: [{ at: 0, scale: 1 }, { at: 30, scale: 1.2 }, { at: 60, scale: 1 }] } },
  packets: { pedido: { label: 'Pedido' } },
  animate: { steps: [{ actions: [SEND, PLAY] }] },
};

const code = (tab: Tab): string => tab.store.useDoc.getState().code ?? tab.store.useDoc.getState().text;
const places = (tab: Tab): unknown => (model(tab).motions as { latido: { frames: { at: number }[] } }).latido.frames.map(({ at }) => at);
const actions = (...list: JsonObject[]): JsonObject => ({ ...FILE, animate: { steps: [{ actions: list }] } });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  closeTabs();
  vi.useRealTimers();
});

/** Time goes by and what each tab writes reaches the other. */
function wait(ana: Tab, beto: Tab, ms: number): void {
  for (let gone = 0; gone < ms; gone += 100) {
    vi.advanceTimersByTime(100);
    exchange(ana, beto);
  }
}

it('nobody corrects a point of an animation while its author still types where it goes', async () => {
  const seed = seedOf(FILE);
  const [ana, beto] = [await openTab(seed, 1, 'd1.json'), await openTab(seed, 2, 'd1.json')];
  const halfway = code(ana).replace(/("at": 6)0/, '$1');
  ana.store.useDoc.getState().setText(halfway);
  exchange(ana, beto);
  wait(ana, beto, 300);
  expect(code(ana)).toBe(halfway);
  expect(beto.made).toBe(0);
  expect(places(beto)).toEqual([0, 6, 30]);
  ana.store.useDoc.getState().setText(halfway.replace('"at": 6', '"at": 65'));
  wait(ana, beto, 300);
  expect([places(ana), places(beto)]).toEqual([[0, 30, 65], [0, 30, 65]]);
});

it('a text left wrong ends in one right for both, and nobody goes on writing it', async () => {
  const seed = seedOf(FILE);
  const [ana, beto] = [await openTab(seed, 1, 'd1.json'), await openTab(seed, 2, 'd1.json')];
  ana.store.useDoc.getState().setText(code(ana).replace(/("at": 6)0/, '$1'));
  wait(ana, beto, SOURCE_QUIET_MS * 4);
  expect(code(ana)).toBe(code(beto));
  expect(places(ana)).toEqual([0, 6, 30]);
  expect(canRead(model(ana))).toBe(true);
  const made = [ana.made, beto.made];
  wait(ana, beto, SOURCE_QUIET_MS * 4);
  expect([ana.made, beto.made]).toEqual(made);
});

it('a step that loses its last box keeps the action that another person adds to it', async () => {
  const start: JsonObject = { ...FILE, animate: { steps: [{ ids: ['a'] }] } };
  const seed = seedOf(start);
  const [ana, beto] = [await openTab(seed, 1, 'd1.json'), await openTab(seed, 2, 'd1.json')];
  const write = (tab: Tab, doc: JsonObject): void => tab.store.useDoc.getState().setText(JSON.stringify(doc, null, 2));
  write(ana, { ...start, animate: { steps: [{ ids: ['a'], actions: [SEND] }] } });
  write(beto, { ...start, animate: { steps: [{ ids: ['b'] }] } });
  exchange(ana, beto);
  write(ana, { ...start, animate: { steps: [{ actions: [SEND] }] } });
  wait(ana, beto, SOURCE_QUIET_MS * 2);
  expect(model(ana)).toEqual(model(beto));
  expect(model(ana).animate).toEqual({ steps: [{ actions: [SEND] }] });
});

it.each(['d1.json', 'd1.oak'])('keeps the data of a case and where they are seen while another person renames their box (%s)', async (file) => {
  const shop: JsonObject = {
    ...FILE,
    format: 3,
    scenarios: [{ id: 'buena', data: { stock: 3 }, seen: { stock: { on: 'b' } }, steps: [{ actions: [SEND] }, { actions: [{ do: 'value', data: 'stock', to: 2 }] }] }],
  };
  const seed = seedOf(shop);
  const [ana, beto] = [await openTab(seed, 1, file), await openTab(seed, 2, file)];
  const run = (tab: Tab, name: string, args: JsonObject): void => {
    const { doc, refused } = runCommands(model(tab), [{ name, args }], { boxes: {}, now: '2026-12-27T10:00:00.000Z', author: { name: 'Ana', agent: false } });
    if (!doc) throw new Error(refused);
    tab.store.useDoc.getState().edit(() => doc);
  };
  run(ana, 'rename', { id: 'b', to: 'inventario' });
  run(beto, 'scenario_edit', { action: 'set', id: 'buena', data: { stock: 3, total: 90 }, seen: { stock: { on: 'b' }, total: { travels: true } } });
  wait(ana, beto, SOURCE_QUIET_MS * 3);
  expect(model(ana)).toEqual(model(beto));
  expect(canRead(model(ana))).toBe(true);
  expect(model(ana).scenarios).toMatchObject([{ data: { stock: 3, total: 90 }, seen: { stock: { on: 'inventario' }, total: { travels: true } } }]);
  run(beto, 'scenario_edit', { action: 'rename_datum', id: 'buena', name: 'stock', to: 'unidades' });
  wait(ana, beto, SOURCE_QUIET_MS * 3);
  expect(model(ana).scenarios).toMatchObject([{ data: { unidades: 3 }, seen: { unidades: { on: 'inventario' } }, steps: [{}, { actions: [{ do: 'value', data: 'unidades', to: 2 }] }] }]);
  expect(model(ana)).toEqual(model(beto));
});

it.each(['d1.json', 'd1.oak'])('keeps the edit of an action that another person puts under another one, also after undo (%s)', async (file) => {
  const seed = seedOf(FILE);
  const [ana, beto] = [await openTab(seed, 1, file), await openTab(seed, 2, file)];
  ana.store.useDoc.getState().edit(() => actions(SEND, { ...PLAY, times: 3 }));
  beto.store.useDoc.getState().edit(() => actions({ ...SEND, then: [PLAY] }));
  wait(ana, beto, SOURCE_QUIET_MS * 3);
  const both = actions({ ...SEND, then: [{ ...PLAY, times: 3 }] });
  expect([model(ana), model(beto)]).toEqual([both, both]);
  expect(code(ana)).toBe(code(beto));
  beto.store.useDoc.getState().undo();
  wait(ana, beto, SOURCE_QUIET_MS * 3);
  expect(model(ana)).toEqual(model(beto));
  expect(canRead(model(ana))).toBe(true);
  expect(JSON.stringify(model(ana).animate).match(/"play"/g)).toHaveLength(1);
});
