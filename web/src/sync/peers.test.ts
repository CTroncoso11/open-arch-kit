// @vitest-environment jsdom
import type { Json, JsonObject } from 'oak-sync';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { codecFor } from '../spec/codec';
import { noticeLine, readDiagram, readPages } from 'oak-format/engine/read-diagram.js';
import { isObject } from 'oak-format/engine/model/model.js';
import { closeTabs, exchange, model, openTab, seedOf, type Tab } from '../test/tabs';
import { SOURCE_QUIET_MS, UNDO_CAPTURE_MS } from './binding';
import { sourceOf } from './text-source';
import { sync } from './yjs';

/** What a person does in a tab. */
type Act = (tab: Tab) => void;

const wait = (ms = UNDO_CAPTURE_MS + 100): void => void vi.advanceTimersByTime(ms);
const run =
  (name: string, args: JsonObject): Act =>
  (tab) => {
    expect(tab.runUi(name, args)).toMatchObject({ changed: true });
    wait();
  };
const style = (action: string, more: JsonObject): Act => run('style_rule', { action, ...more });
const steps = (action: string, more: JsonObject = {}): Act => run('animation_edit', { action, ...more });
const cell = (row: number, col: number, text: string): Act => run('table_edit', { id: 't', op: 'set-cell', row, col, text });
const edit =
  (change: (doc: JsonObject) => JsonObject): Act =>
  (tab) => {
    tab.store.useDoc.getState().edit(change);
    wait();
  };
const type =
  (from: string, to: string): Act =>
  (tab) => {
    const { code, text, setText } = tab.store.useDoc.getState();
    const now = code ?? text;
    expect(now).toContain(from);
    setText(now.replace(from, to));
    wait();
  };
const undo: Act = (tab) => tab.store.useDoc.getState().undo();
const redo: Act = (tab) => tab.store.useDoc.getState().redo();

const notices = (doc: JsonObject): string[] => (Array.isArray(doc.pages) ? readPages(doc) : readDiagram(doc)).notices.map(noticeLine);

/** Everyone gets the changes of everyone until nobody has more to say: the copies are equal, and what each person sees reads and is that. */
function meet(ana: Tab, beto: Tab, file: string): JsonObject {
  for (let round = 0; round < 3; round++) {
    exchange(ana, beto);
    wait(SOURCE_QUIET_MS + 100);
  }
  const doc = model(ana);
  expect(model(beto)).toEqual(doc);
  for (const tab of [ana, beto]) {
    const shown = codecFor(file).parse(tab.store.useDoc.getState().text);
    expect(shown && sync.readDoc(sync.docFromJson(shown))).toEqual(doc);
  }
  expect(() => notices(doc)).not.toThrow();
  return doc;
}

const PLAIN: JsonObject = {
  type: 'flow',
  nodes: [
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
    { id: 'c', label: 'C' },
  ],
  edges: [{ from: 'a', to: 'b' }],
};
const FULL: JsonObject = {
  ...PLAIN,
  format: 2,
  colors: { marca: '#c33c00' },
  styles: { '.critico': { order: 1, fill: 'marca' }, '.viejo': { order: 2, opacity: 0.5 } },
  positions: { a: { x: 0, y: 0 }, b: { x: 200, y: 0 }, c: { x: 400, y: 0 } },
  animate: { steps: ['a', 'b', 'c'].map((id) => ({ ids: [id], label: `paso ${id}` })) },
};
const TABLE: JsonObject = { ...PLAIN, shapes: [{ id: 't', kind: 'table', x: 0, y: 200, width: 300, height: 120, rows: [['Dato', 'Valor'], ['uno', '1']] }] };
const PAGES: JsonObject = {
  type: 'pages',
  pages: [
    { id: 'p1', name: 'Uno', diagram: PLAIN },
    { id: 'p2', name: 'Dos', diagram: PLAIN },
  ],
};

const at = (doc: Json | undefined, ...path: (string | number)[]): Json | undefined =>
  path.reduce<Json | undefined>((value, key) => (Array.isArray(value) ? value[Number(key)] : isObject(value) ? value[key] : undefined), doc);
const stepLabels = (doc: JsonObject): unknown[] => {
  const list = at(doc, 'animate', 'steps');
  return Array.isArray(list) ? list.map((step) => at(step, 'label')) : [];
};
const styleNames = (doc: JsonObject): string[] => Object.keys(isObject(doc.styles) ? doc.styles : {}).sort();

/** Whoever has the highest client number wins what both write, so each case runs with each person as the one that wins. */
const WINNERS: [string, number, number][] = [
  ['ana', 2, 1],
  ['beto', 1, 2],
];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  closeTabs();
  vi.useRealTimers();
});

describe.each(WINNERS)('two people who edit at once, %s wins', (_name, one, two) => {
  const open = async (doc: JsonObject, file: string): Promise<[Tab, Tab]> => {
    const seed = seedOf(doc);
    return [await openTab(seed, one, file), await openTab(seed, two, file)];
  };

  it('undoing a change of a field both changed leaves what the other person wrote', async () => {
    const [ana, beto] = await open(FULL, 'd1.json');
    run('set_text', { id: 'a', text: 'de ana' })(ana);
    run('set_text', { id: 'a', text: 'de beto' })(beto);
    meet(ana, beto, 'd1.json');
    undo(ana);
    expect(at(meet(ana, beto, 'd1.json'), 'nodes', 0, 'label')).toBe('de beto');
  });

  it('undoing a drag of a box both dragged keeps a whole position', async () => {
    const [ana, beto] = await open(FULL, 'd1.json');
    const drag = (x: number): Act => edit((doc) => ({ ...doc, positions: { ...(isObject(doc.positions) ? doc.positions : {}), a: { x, y: x } } }));
    drag(11)(ana);
    drag(22)(beto);
    meet(ana, beto, 'd1.json');
    undo(ana);
    expect(at(meet(ana, beto, 'd1.json'), 'positions', 'a')).toEqual({ x: 22, y: 22 });
  });

  it('undoing the creation of a style keeps what the other person wrote in it, and it draws', async () => {
    const [ana, beto] = await open(FULL, 'd1.oak');
    style('set_style', { name: '.nuevo', look: { opacity: 0.3 } })(ana);
    meet(ana, beto, 'd1.oak');
    style('set_style', { name: '.nuevo', look: { stroke: '#112233' } })(beto);
    meet(ana, beto, 'd1.oak');
    undo(ana);
    expect(at(meet(ana, beto, 'd1.oak'), 'styles', '.nuevo')).toEqual({ order: 3, stroke: '#112233' });
  });

  it('undoing the first step keeps the steps of the other person', async () => {
    const [ana, beto] = await open(PLAIN, 'd1.oak');
    steps('add_step', { ids: ['a'], label: 'uno' })(ana);
    meet(ana, beto, 'd1.oak');
    steps('add_step', { ids: ['b'], label: 'dos' })(beto);
    meet(ana, beto, 'd1.oak');
    undo(ana);
    expect(stepLabels(meet(ana, beto, 'd1.oak'))).toEqual(['dos']);
    redo(ana);
    expect(stepLabels(meet(ana, beto, 'd1.oak')).sort()).toEqual(['dos', 'uno']);
  });

  it('undoing the move of a step keeps the text the other person wrote in it since', async () => {
    const [ana, beto] = await open(FULL, 'd1.oak');
    steps('move_step', { from: 0, to: 2 })(ana);
    meet(ana, beto, 'd1.oak');
    steps('update_step', { at: 2, label: 'de beto' })(beto);
    meet(ana, beto, 'd1.oak');
    undo(ana);
    expect(stepLabels(meet(ana, beto, 'd1.oak'))).toEqual(['de beto', 'paso b', 'paso c']);
  });

  it('undoing a style brings back the format when the other person uses one', async () => {
    const [ana, beto] = await open(PLAIN, 'd1.oak');
    run('style', { ids: ['a'], opacity: 0.4 })(ana);
    meet(ana, beto, 'd1.oak');
    run('style', { ids: ['b'], opacity: 0.6 })(beto);
    meet(ana, beto, 'd1.oak');
    undo(ana);
    const doc = meet(ana, beto, 'd1.oak');
    expect(doc.format).toBe(2);
    expect(at(doc, 'nodes', 1, 'opacity')).toBe(0.6);
    expect(notices(doc)).toEqual([]);
  });

  it('undoing the deletion of a page brings back the edit the other person made in it', async () => {
    const [ana, beto] = await open(PAGES, 'd1.json');
    run('page_delete', { id: 'p2' })(ana);
    beto.store.useDoc.getState().setPage('p2');
    run('set_text', { id: 'a', text: 'de beto' })(beto);
    meet(ana, beto, 'd1.json');
    undo(ana);
    expect(at(meet(ana, beto, 'd1.json'), 'pages', 1, 'diagram', 'nodes', 0, 'label')).toBe('de beto');
  });

  it('the last styles, colours and steps removed by one keep the one the other adds', async () => {
    const [ana, beto] = await open(FULL, 'd1.oak');
    for (const name of ['.critico', '.viejo']) style('remove_style', { name })(ana);
    style('remove_color', { name: 'marca' })(ana);
    steps('clear')(ana);
    style('set_style', { name: '.dos', look: { opacity: 0.4 } })(beto);
    style('set_color', { name: 'nuevo', value: '#010203' })(beto);
    steps('add_step', { ids: ['a'], label: 'nuevo' })(beto);
    const doc = meet(ana, beto, 'd1.oak');
    expect(styleNames(doc)).toEqual(['.dos']);
    expect(doc.colors).toEqual({ nuevo: '#010203' });
    expect(stepLabels(doc)).toEqual(['nuevo']);
  });

  it('two people who write the same cell leave one, and undo does not add another', async () => {
    const [ana, beto] = await open(TABLE, 'd1.json');
    cell(1, 1, '10')(ana);
    cell(1, 1, '11')(beto);
    const row = at(meet(ana, beto, 'd1.json'), 'shapes', 0, 'rows', 1);
    expect(row).toEqual(['uno', one > two ? '10' : '11']);
    undo(ana);
    expect(at(meet(ana, beto, 'd1.json'), 'shapes', 0, 'rows', 1)).toHaveLength(2);
  });

  it('undoing a cell the other person wrote over since leaves what they wrote', async () => {
    const [ana, beto] = await open(TABLE, 'd1.json');
    cell(1, 1, '10')(ana);
    meet(ana, beto, 'd1.json');
    cell(1, 1, '11')(beto);
    meet(ana, beto, 'd1.json');
    undo(ana);
    expect(at(meet(ana, beto, 'd1.json'), 'shapes', 0, 'rows', 1)).toEqual(['uno', '11']);
  });

  it('two people who write different cells of a row keep both', async () => {
    const [ana, beto] = await open(TABLE, 'd1.json');
    cell(1, 0, 'UNO')(ana);
    cell(1, 1, '11')(beto);
    expect(at(meet(ana, beto, 'd1.json'), 'shapes', 0, 'rows', 1)).toEqual(['UNO', '11']);
  });

  it('two people who each take a different box out of a step leave no empty step, which does not draw', async () => {
    const both = { ...FULL, animate: { steps: [{ ids: ['a', 'b'], label: 'los dos' }, { ids: ['c'], label: 'paso c' }] } };
    const [ana, beto] = await open(both, 'd1.oak');
    steps('update_step', { at: 0, ids: ['a'] })(ana);
    steps('update_step', { at: 0, ids: ['b'] })(beto);
    expect(stepLabels(meet(ana, beto, 'd1.oak'))).toEqual(['paso c']);
  });

  it('two people who each delete a different page do not leave the file without pages', async () => {
    const [ana, beto] = await open(PAGES, 'd1.json');
    run('page_delete', { id: 'p1' })(ana);
    run('page_delete', { id: 'p2' })(beto);
    expect(at(meet(ana, beto, 'd1.json'), 'pages')).toHaveLength(2);
    undo(ana);
    expect(at(meet(ana, beto, 'd1.json'), 'pages')).toHaveLength(2);
  });

  it('undoing typing the other person wrote over since does not mix both into something that does not draw', async () => {
    const [ana, beto] = await open(FULL, 'd1.json');
    type('#c33c00', '#089402')(ana);
    meet(ana, beto, 'd1.json');
    style('set_color', { name: 'marca', value: '#080388' })(beto);
    meet(ana, beto, 'd1.json');
    undo(ana);
    expect(at(meet(ana, beto, 'd1.json'), 'colors', 'marca')).toBe('#080388');
  });

  it.each(['oak', 'json'])('the shared .%s text reads again after two edits that do not fit together in it', async (format) => {
    const file = `d1.${format}`;
    const [ana, beto] = await open(FULL, file);
    type('paso c', 'paso final')(ana);
    meet(ana, beto, file);
    style('set_style', { name: '.nuevo', look: { opacity: 0.3 } })(ana);
    style('set_style', { name: '.nuevo', look: { stroke: '#112233' } })(beto);
    const doc = meet(ana, beto, file);
    expect(at(doc, 'styles', '.nuevo')).toMatchObject({ opacity: 0.3, stroke: '#112233' });
    const text = sourceOf(ana.doc, format)?.toString();
    const read = text === undefined ? undefined : codecFor(file).parse(text);
    expect(read && sync.readDoc(sync.docFromJson(read))).toEqual(doc);
  });
});
