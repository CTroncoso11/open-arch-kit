// @vitest-environment jsdom
import { DOC_ROOT, type JsonObject } from 'oak-sync';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { collabTexts } from '../../../src/i18n/collab.ts';
import { isObject } from 'oak-format/engine/model/model.js';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import type { HistoryMode } from '../store/doc';
import { closeTabs, exchange, model, openTab, seedOf, type Tab } from '../test/tabs';
import { MAX_SHOW_MS, UNDO_CAPTURE_MS } from './binding';
import { RESTORE_ORIGIN } from './yjs';

const FLOW: JsonObject = {
  type: 'flow',
  nodes: ['a', 'b', 'c', 'd'].map((id) => ({ id, label: id.toUpperCase() })),
  edges: [],
};

type Ui = typeof import('../store/ui').useUi;
/** Two people, and the notices that the first one sees. */
interface Two {
  ana: Tab;
  beto: Tab;
  notices: string[];
}

/** Whoever has the highest client number wins what both write. */
const WINNERS: [string, number, number][] = [
  ['ana', 2, 1],
  ['beto', 1, 2],
];

async function open(one = 1, two = 2, start: JsonObject = FLOW, file = 'd1.json'): Promise<Two> {
  const seed = seedOf(start);
  const beto = await openTab(seed, two, file);
  const ana = await openTab(seed, one, file);
  const { useUi }: { useUi: Ui } = await import('../store/ui');
  const notices: string[] = [];
  useUi.subscribe((s, prev) => {
    if (s.toast === prev.toast || s.toast === undefined) return;
    notices.push(s.toast);
    useUi.setState({ toast: undefined });
  });
  return { ana, beto, notices };
}

const nodesOf = (doc: JsonObject): JsonObject[] => (Array.isArray(doc.nodes) ? doc.nodes.filter(isObject) : []);
const labels = (tab: Tab): Record<string, unknown> => Object.fromEntries(nodesOf(model(tab)).map(({ id, label }) => [String(id), label]));
const steps = (tab: Tab): number => tab.store.useDoc.getState().past.length;
const undo = (tab: Tab): void => tab.store.useDoc.getState().undo();
const redo = (tab: Tab): void => tab.store.useDoc.getState().redo();
/** The clock that groups undo steps, and the timers. */
const wait = (ms: number): void => void vi.advanceTimersByTime(ms);
const share = ({ ana, beto }: Two): void => {
  exchange(ana, beto);
  wait(MAX_SHOW_MS);
};

/** A command of the panels. */
const run = (tab: Tab, name: string, args: JsonObject, mode: HistoryMode = 'push'): void => expect(tab.runUi(name, args, { mode })).toMatchObject({ changed: true });

const modes: HistoryMode[] = ['push', 'push', 'coalesce', 'skip'];
/** Numbers under `n` that look random and are the same in every run. */
function dice(seed: number): (n: number) => number {
  let last = seed;
  return (n) => {
    last = (last * 1103515245 + 12345) % 2147483648;
    return Math.floor((last / 2147483648) * n);
  };
}

/** An edit of the store: a quick `push` right after another, a letter or a repeat of a long press. */
const set = (tab: Tab, id: string, fields: JsonObject, mode: HistoryMode = 'push'): void => {
  tab.store.useDoc.getState().edit((doc) => ({ ...doc, nodes: nodesOf(doc).map((node) => (node.id === id ? { ...node, ...fields } : node)) }), mode);
};
const without = (tab: Tab, id: string, key: string, mode: HistoryMode = 'push'): void => {
  tab.store.useDoc.getState().edit((doc) => ({ ...doc, nodes: nodesOf(doc).map((node) => (node.id === id ? Object.fromEntries(Object.entries(node).filter(([k]) => k !== key)) : node)) }), mode);
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
});

afterEach(() => {
  closeTabs();
  vi.useRealTimers();
});

describe.each(WINNERS)('what one undo takes back next to another person, %s wins', (_name, one, two) => {
  it('each quick command is its own step, and the work of the other person stays', async () => {
    const both = await open(one, two);
    const { ana, beto, notices } = both;
    for (const id of ['a', 'b', 'c']) run(ana, 'set_text', { id, text: `${id}1` });
    set(beto, 'd', { label: 'De Beto' });
    exchange(ana, beto);
    run(ana, 'set_text', { id: 'a', text: 'a2' });
    share(both);
    expect(steps(ana)).toBe(4);
    const seen: unknown[] = [];
    while (steps(ana) > 0) {
      undo(ana);
      share(both);
      expect(model(beto)).toEqual(model(ana));
      seen.push(Object.values(labels(ana)).join(' '));
    }
    expect(seen).toEqual(['a1 b1 c1 De Beto', 'a1 b1 C De Beto', 'a1 B C De Beto', 'A B C De Beto']);
    for (let i = 0; i < 4; i++) redo(ana);
    share(both);
    expect(labels(beto)).toEqual({ a: 'a2', b: 'b1', c: 'c1', d: 'De Beto' });
    expect(notices).toEqual([]);
  });

  it('a long press is one step with its first change, and the next command is another', async () => {
    const both = await open(one, two);
    const { ana, beto } = both;
    run(ana, 'set_text', { id: 'b', text: 'antes' });
    run(ana, 'set_fields', { ids: ['a'], fields: { sub: '100' } });
    for (let ms = 110; ms <= 200; ms += 10) {
      wait(70);
      run(ana, 'set_fields', { ids: ['a'], fields: { sub: String(ms) } }, 'skip');
      if (ms === 150) set(beto, 'c', { label: 'De Beto' });
      exchange(ana, beto);
    }
    run(ana, 'set_text', { id: 'd', text: 'después' });
    share(both);
    expect(steps(ana)).toBe(3);
    undo(ana);
    expect(nodesOf(model(ana))[0]).toEqual({ id: 'a', label: 'A', sub: '200' });
    undo(ana);
    expect(nodesOf(model(ana))[0]).toEqual({ id: 'a', label: 'A' });
    expect(labels(ana)).toMatchObject({ b: 'antes', c: 'De Beto', d: 'D' });
    redo(ana);
    share(both);
    expect(nodesOf(model(beto))[0]).toEqual({ id: 'a', label: 'A', sub: '200' });
    expect(labels(beto)).toMatchObject({ b: 'antes', c: 'De Beto', d: 'D' });
  });

  it('typing in a field that is still on its way does not join the command that comes after it', async () => {
    const { ana } = await open(one, two);
    for (const label of ['p', 'pa', 'pag']) run(ana, 'set_text', { id: 'a', text: label }, 'coalesce');
    run(ana, 'set_text', { id: 'b', text: 'otra' });
    expect(steps(ana)).toBe(2);
    undo(ana);
    expect(labels(ana)).toMatchObject({ a: 'pag', b: 'B' });
    undo(ana);
    expect(labels(ana)).toMatchObject({ a: 'A', b: 'B' });
  });

  it('repeats after an undo are a new step', async () => {
    const { ana } = await open(one, two);
    set(ana, 'a', { label: 'a1' });
    set(ana, 'b', { label: 'b1' });
    undo(ana);
    set(ana, 'c', { label: 'c1' }, 'skip');
    wait(100);
    expect(steps(ana)).toBe(2);
    undo(ana);
    expect(labels(ana)).toMatchObject({ a: 'a1', b: 'B', c: 'C' });
  });

  it('any mix of commands and repeats goes all the way back and forth without touching what the other person did', async () => {
    const random = dice(7);
    for (let round = 0; round < 12; round++) {
      const both = await open(one, two);
      const { ana, beto, notices } = both;
      for (let i = 0; i < 25; i++) {
        const mode = modes[random(modes.length)] ?? 'push';
        const id = random(2) ? 'a' : 'b';
        if (random(8) === 0) undo(ana);
        else if (random(5) === 0) without(ana, id, 'width', mode);
        else set(ana, id, { width: 100 + random(3) * 10 }, mode);
        if (random(3) === 0) set(beto, random(2) ? 'c' : 'd', { label: `Beto ${i}` });
        if (random(2)) wait(random(2) ? 60 : UNDO_CAPTURE_MS + 1);
        if (random(2)) exchange(ana, beto);
      }
      wait(MAX_SHOW_MS);
      share(both);
      const end = model(ana);
      const start = { ...end, nodes: nodesOf(end).map((node) => (node.id === 'a' || node.id === 'b' ? { id: node.id, label: String(node.id).toUpperCase() } : node)) };
      const made = steps(ana);
      for (let i = 0; i < made; i++) {
        const before = JSON.stringify(model(ana));
        undo(ana);
        expect(JSON.stringify(model(ana))).not.toBe(before);
      }
      expect(steps(ana)).toBe(0);
      share(both);
      expect(model(beto)).toEqual(start);
      for (let i = 0; i < made; i++) redo(ana);
      share(both);
      expect(model(beto)).toEqual(end);
      expect(notices).toEqual([]);
      closeTabs();
    }
  });

  it('an undo or a redo never takes away what the other person wrote last in the same field', async () => {
    const random = dice(11);
    for (let round = 0; round < 12; round++) {
      const both = await open(one, two);
      const { ana, beto } = both;
      const sub = (): string => String(nodesOf(model(ana))[0]?.sub ?? '');
      /** Nothing of Ana came after what Beto wrote. */
      let isBetos = false;
      for (let i = 0; i < 40; i++) {
        const before = sub();
        const byBeto = isBetos;
        const act = random(10);
        isBetos = act < 3 || (act < 6 && isBetos);
        if (act < 3) set(beto, 'a', { sub: `Beto ${i}` });
        else if (act < 5) undo(ana);
        else if (act < 6) redo(ana);
        else if (act < 7) without(ana, 'a', 'sub', modes[random(modes.length)]);
        else set(ana, 'a', { sub: `Ana ${random(2)}` }, modes[random(modes.length)]);
        if (before.startsWith('Beto') && ((act >= 3 && act < 5) || (act === 5 && byBeto))) expect(sub()).toBe(before);
        wait(random(2) ? 60 : UNDO_CAPTURE_MS + 1);
        share(both);
        expect(model(beto)).toEqual(model(ana));
      }
      closeTabs();
    }
  });
});

describe('one field that is written, taken out and undone', () => {
  type Act = 'undo' | [HistoryMode, number | undefined];
  const cases: [string, number[], Act[]][] = [
    ['a long press on a field without a value leaves it without a value', [2, 0], [['push', 1], ['skip', 2]]],
    ['a long press on a field that had been emptied', [2, 0, 1, 0], [['push', 1], ['push', undefined], ['push', 1], ['skip', 2]]],
    ['a new edit after an undo does not hide what was there before', [1, 0], [['push', 1], ['push', undefined], ['push', 2], 'undo', 'undo', ['push', 3], 'undo']],
    ['a value that comes back after an undo', [1, 0], [['push', 1], ['push', 2], 'undo', ['skip', 2], ['skip', 1]]],
  ];
  it.each(cases)('%s', async (_what, back, acts) => {
    const { ana, notices } = await open();
    const width = (): unknown => nodesOf(model(ana))[0]?.width ?? 0;
    for (const act of acts) {
      if (act === 'undo') undo(ana);
      else if (act[1] === undefined) without(ana, 'a', 'width', act[0]);
      else set(ana, 'a', { width: act[1] }, act[0]);
      wait(60);
    }
    const seen = [width()];
    while (steps(ana) > 0) {
      undo(ana);
      seen.push(width());
    }
    expect(seen).toEqual(back);
    for (let i = 1; i < back.length; i++) redo(ana);
    expect(width()).toBe(back[0]);
    expect(notices).toEqual([]);
  });
});

describe('a step that changes nothing', () => {
  it('goes away when the value comes back, also with a change of the other person in between, and the step before still works', async () => {
    const both = await open();
    const { ana, beto, notices } = both;
    run(ana, 'set_fields', { ids: ['a'], fields: { sub: '100' } });
    run(ana, 'set_fields', { ids: ['a'], fields: { sub: '110' } });
    set(beto, 'b', { label: 'De Beto' });
    share(both);
    run(ana, 'set_fields', { ids: ['a'], fields: { sub: '100' } }, 'skip');
    wait(100);
    expect(steps(ana)).toBe(1);
    run(ana, 'set_fields', { ids: ['a'], fields: { sub: '90' } }, 'skip');
    wait(100);
    expect(steps(ana)).toBe(2);
    undo(ana);
    expect(nodesOf(model(ana))[0]).toMatchObject({ sub: '100' });
    undo(ana);
    expect(model(ana)).toEqual({ ...FLOW, nodes: nodesOf(FLOW).map((node) => (node.id === 'b' ? { ...node, label: 'De Beto' } : node)) });
    expect(notices).toEqual([]);
    redo(ana);
    redo(ana);
    share(both);
    expect(nodesOf(model(beto))[0]).toMatchObject({ sub: '90' });
  });

  it('goes away when a field is set and taken out in one go, and Deshacer turns off', async () => {
    const { ana } = await open();
    set(ana, 'a', { width: 100 }, 'coalesce');
    expect(steps(ana)).toBe(1);
    without(ana, 'a', 'width', 'coalesce');
    wait(100);
    expect(steps(ana)).toBe(0);
  });

  it('a limit set and taken out with two quick touches are two steps, without any notice', async () => {
    const { ana, notices } = await open();
    set(ana, 'a', { width: 100 });
    without(ana, 'a', 'width');
    undo(ana);
    expect(nodesOf(model(ana))[0]).toEqual({ id: 'a', label: 'A', width: 100 });
    undo(ana);
    expect(model(ana)).toEqual(FLOW);
    expect(notices).toEqual([]);
  });

  it.each(['d1.json', 'd1.oak'])('goes away when a letter is typed in the code and taken out, but not the command before it (%s)', async (file) => {
    const { ana } = await open(1, 2, FLOW, file);
    const code = (): string => ana.store.useDoc.getState().code ?? ana.store.useDoc.getState().text;
    const type = (text: string): void => ana.store.useDoc.getState().setText(text);
    set(ana, 'a', { label: 'Mío' });
    const before = code();
    type(before.replace('Mío', 'Míox'));
    expect(steps(ana)).toBe(2);
    type(before);
    expect(steps(ana)).toBe(1);
    type(before.replace('Mío', 'Míoy'));
    expect(steps(ana)).toBe(2);
    undo(ana);
    expect(labels(ana).a).toBe('Mío');
    undo(ana);
    expect(labels(ana).a).toBe('A');
  });
});

describe('the notice of an undo without effect', () => {
  const { nothingToUndo, skippedUndo } = panelTexts().sync;
  const { noEffect } = collabTexts();

  it('names another person when they wrote over it', async () => {
    const both = await open();
    const { ana, beto, notices } = both;
    set(ana, 'b', { label: 'b1' });
    set(ana, 'a', { label: 'a1' });
    share(both);
    set(beto, 'a', { label: 'De Beto' });
    share(both);
    undo(ana);
    expect(notices).toEqual([skippedUndo]);
    expect(labels(ana)).toMatchObject({ a: 'De Beto', b: 'B' });
  });

  it('names another person also when their value is back after an undo, and leaves it there', async () => {
    const both = await open(1, 2, { ...FLOW, nodes: nodesOf(FLOW).map((node) => ({ ...node, width: 100 })) });
    const { ana, beto, notices } = both;
    without(ana, 'a', 'width');
    share(both);
    set(beto, 'a', { width: 300 });
    share(both);
    without(ana, 'a', 'width');
    undo(ana);
    expect(nodesOf(model(ana))[0]).toMatchObject({ width: 300 });
    undo(ana);
    share(both);
    expect(nodesOf(model(beto))[0]).toMatchObject({ width: 300 });
    expect(notices).toEqual([nothingToUndo]);
  });

  it('names another person when they put a value where this tab took one out, or delete what held it', async () => {
    const both = await open(1, 2, { ...FLOW, nodes: nodesOf(FLOW).map((node) => ({ ...node, width: 100 })) });
    const { ana, beto, notices } = both;
    without(ana, 'a', 'width');
    share(both);
    set(beto, 'a', { width: 300 });
    share(both);
    undo(ana);
    expect(notices).toEqual([nothingToUndo]);
    expect(nodesOf(model(ana))[0]).toMatchObject({ width: 300 });
    without(ana, 'b', 'width');
    share(both);
    beto.store.useDoc.getState().edit((doc) => ({ ...doc, nodes: nodesOf(doc).filter(({ id }) => id !== 'b') }));
    share(both);
    undo(ana);
    expect(notices).toEqual([nothingToUndo, nothingToUndo]);
    expect(labels(ana).b).toBeUndefined();
  });

  it('names nobody when the change went away in this tab, even with another person at work elsewhere', async () => {
    const both = await open();
    const { ana, beto, notices } = both;
    const lose = (): void => void ana.doc.transact(() => ana.doc.getMap(DOC_ROOT).delete('title'), RESTORE_ORIGIN);
    const name = (title: string): void => void ana.store.useDoc.getState().edit((doc) => ({ ...doc, title }));
    set(ana, 'a', { label: 'a1' });
    name('Uno');
    set(beto, 'b', { label: 'De Beto' });
    share(both);
    lose();
    undo(ana);
    expect(notices).toEqual([noEffect.undo.one]);
    expect(labels(ana)).toMatchObject({ a: 'A', b: 'De Beto' });
    name('Dos');
    lose();
    undo(ana);
    expect(notices).toEqual([noEffect.undo.one, noEffect.undo.nothing]);
  });
});
