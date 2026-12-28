import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { expectBestTime } from 'oak-format/engine/test-utils/best-time.js';
import { agreed, apartBy, change, exchange, lateBy, people, sync } from '../test-utils/people.js';
import { DOC_ROOT, sameDoc, type Json, type JsonObject } from './json-yjs.js';

const apart = apartBy(exchange);
const late = lateBy(exchange);

const withSteps = (steps: Json[]): JsonObject => ({ type: 'flow', nodes: [{ id: 'a' }, { id: 'b' }], animate: { steps } });
const isObject = (v: Json | undefined): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v);
const listAt = (value: Json | undefined): Json[] => (Array.isArray(value) ? value : []);
const stepsIn = (doc: JsonObject): Json[] => (isObject(doc.animate) ? listAt(doc.animate.steps) : []);
const stepsOf = (doc: Y.Doc): Json[] => stepsIn(sync.readDoc(doc));

const A: JsonObject = { ids: ['a'], text: 'Llega el pedido' };
const B: JsonObject = { ids: ['b'], text: 'Se valida' };
const C: JsonObject = { ids: ['c'], text: 'Se guarda' };
const D: JsonObject = { ids: ['d'], text: 'Se avisa' };
const START = withSteps([A, B, C]);

describe.each([
  ['at the same time', apart],
  ['on a copy that is behind', late],
])('two people edit a list without ids %s', (_name, merge) => {
  const steps = (start: Json[], ...versions: Json[][]): Json[] => stepsIn(merge(withSteps(start), ...versions.map(withSteps)));

  it('keeps changes to different steps', () => {
    expect(steps([A, B, C], [{ ...A, text: 'Entra' }, B, C], [A, B, { ...C, seconds: 3 }])).toEqual([{ ...A, text: 'Entra' }, B, { ...C, seconds: 3 }]);
  });

  it('keeps changes to different fields of the same step', () => {
    expect(steps([A, B, C], [A, { ...B, text: 'Se revisa' }, C], [A, { ...B, seconds: 3 }, C])).toEqual([A, { ...B, text: 'Se revisa', seconds: 3 }, C]);
  });

  it('keeps a new step and an edit, or two new steps', () => {
    expect(steps([A, B, C], [A, D, B, C], [A, { ...B, seconds: 3 }, C])).toEqual([A, D, { ...B, seconds: 3 }, C]);
    const both = steps([A, B], [A, B, C], [A, B, D]);
    expect(both.slice(0, 2)).toEqual([A, B]);
    expect(both).toHaveLength(4);
    expect(both).toEqual(expect.arrayContaining([C, D]));
  });

  it('removes one step and keeps the edit of another', () => {
    expect(steps([A, B, C], [B, C], [A, B, { ...C, seconds: 3 }])).toEqual([B, { ...C, seconds: 3 }]);
    expect(steps([A, B, C], [A, { ...B, seconds: 3 }, C], [A, B])).toEqual([A, { ...B, seconds: 3 }]);
  });

  it('a step edited by one and deleted by the other is gone, in both orders', () => {
    expect(steps([A, B, C], [A, C], [A, { ...B, text: 'Se revisa' }, C])).toEqual([A, C]);
    expect(steps([A, B, C], [A, { ...B, text: 'Se revisa' }, C], [A, C])).toEqual([A, C]);
  });

  it('a step deleted by both goes once', () => {
    expect(steps([A, B, C], [A, C], [A, C])).toEqual([A, C]);
    expect(steps([A, B, B, C], [A, B, C], [A, B, C]).filter((s) => isObject(s) && s.text === B.text).length).toBeLessThanOrEqual(1);
  });

  it('keeps a new step put where the other deleted one', () => {
    expect(steps([A, B, C], [A, D, C], [A, C])).toEqual([A, D, C]);
    expect(steps([A, B, C], [A, C], [A, D, C])).toEqual([A, D, C]);
  });

  it('a move and an edit of another step both stay', () => {
    expect(steps([A, B, C, D], [B, C, D, A], [A, B, { ...C, seconds: 3 }, D])).toEqual([B, { ...C, seconds: 3 }, D, A]);
    expect(steps([A, B, C, D], [A, { ...B, seconds: 3 }, C, D], [D, A, B, C])).toEqual([D, A, { ...B, seconds: 3 }, C]);
  });

  it('a move and a new step both stay', () => {
    expect(steps([A, B, C], [B, C, A], [A, B, D, C])).toEqual([B, D, C, A]);
  });

  it('does not mix up equal steps', () => {
    expect(steps([A, A, A], [A, { ...A, seconds: 2 }, A], [A, A, { ...A, seconds: 9 }])).toEqual([A, { ...A, seconds: 2 }, { ...A, seconds: 9 }]);
    expect(steps([A, A, B], [A, A, { ...B, seconds: 2 }], [A, { ...A, seconds: 9 }, B])).toEqual([A, { ...A, seconds: 9 }, { ...B, seconds: 2 }]);
  });

  it('follows the same rule in lists of plain values', () => {
    const ids = (...list: string[]): Json[] => [{ ids: list, text: 'Paso' }];
    expect(steps(ids('a', 'b', 'c'), ids('a', 'b', 'c', 'd'), ids('b', 'c'))).toEqual(ids('b', 'c', 'd'));
    expect(steps(ids('a', 'b', 'c'), ids('a', 'x', 'c'), ids('a', 'b'))).toEqual(ids('a', 'x'));
    expect(steps(ids('a', 'b', 'c'), ids('a', 'c'), ids('a', 'c'))).toEqual(ids('a', 'c'));
    const [repeated] = steps(ids('w', 'w', 'z'), ids('w', 'w', 'y'), ids('w', 'w', 'w', 'z'));
    expect(isObject(repeated) && listAt(repeated.ids).map(String).sort()).toEqual(['w', 'w', 'w', 'y']);
  });

  it('follows the same rule in rows of tables', () => {
    const table = (...rows: string[][]): JsonObject => ({ type: 'canvas', shapes: [{ id: 't', kind: 'table', rows }] });
    const start = table(['Dato', 'Valor'], ['uno', '1'], ['dos', '2']);
    const mine = table(['Dato', 'Valor'], ['uno', '10'], ['dos', '2']);
    const theirs = table(['Dato', 'Monto'], ['uno', '1'], ['dos', '2'], ['tres', '3']);
    expect(merge(start, mine, theirs)).toEqual(table(['Dato', 'Monto'], ['uno', '10'], ['dos', '2'], ['tres', '3']));
  });

  it('follows the same rule in nested lists', () => {
    const play = (on: string, more: JsonObject = {}): JsonObject => ({ do: 'play', on, ...more });
    const step = (actions: Json[], more: JsonObject = {}): JsonObject => ({ ids: ['a'], actions, ...more });
    const start = [step([play('a', { then: [play('b'), play('c')] }), play('d')])];
    const mine = [step([play('a', { then: [play('b', { times: 2 }), play('c')] }), play('d')])];
    const theirs = [step([play('a', { then: [play('b'), play('c'), play('e')] }), play('d', { delay: 1 })], { edges: [{ from: 'a', to: 'b' }] })];
    expect(steps(start, mine, theirs)).toEqual([
      step([play('a', { then: [play('b', { times: 2 }), play('c'), play('e')] }), play('d', { delay: 1 })], { edges: [{ from: 'a', to: 'b' }] }),
    ]);
  });

  it('merges three people', () => {
    const merged = steps([A, B, C], [{ ...A, seconds: 1 }, B, C], [A, C], [A, B, C, D]);
    expect(merged).toEqual([{ ...A, seconds: 1 }, C, D]);
    expect(steps([A, B, C], [A, { ...B, seconds: 1 }, C], [A, { ...B, edges: [{ from: 'a', to: 'b' }] }, C], [A, { ...B, text: 'Otro' }, C])).toEqual([
      A,
      { ...B, seconds: 1, edges: [{ from: 'a', to: 'b' }], text: 'Otro' },
      C,
    ]);
  });
});

describe('a copy that is behind', () => {
  const steps = (start: Json[], ...versions: Json[][]): Json[] => stepsIn(late(withSteps(start), ...versions.map(withSteps)));

  it('a step both moved ends once, where the last one put it', () => {
    expect(steps([A, B, C, D], [B, C, D, A], [B, A, C, D])).toEqual([B, A, C, D]);
  });

  it('a step one moved keeps the edit of the other, and goes when the other deletes it', () => {
    expect(steps([A, B, C, D], [B, C, D, A], [{ ...A, seconds: 3 }, B, C, D])).toEqual([B, C, D, { ...A, seconds: 3 }]);
    expect(steps([A, B, C, D], [{ ...A, seconds: 3 }, B, C, D], [B, C, D, A])).toEqual([B, C, D, { ...A, seconds: 3 }]);
    expect(steps([A, B, C, D], [B, C, D, A], [B, C, D])).toEqual([B, C, D]);
    expect(steps([A, B, C, D], [B, C, D], [B, C, D, A])).toEqual([B, C, D]);
  });

  it('a step moved and edited at once is still the same step', () => {
    const moved = { ...A, seconds: 3 };
    expect(steps([A, B, C, D], [B, C, D, moved], [{ ...A, edges: [{ from: 'a', to: 'b' }] }, B, C, D])).toEqual([B, C, D, { ...moved, edges: [{ from: 'a', to: 'b' }] }]);
    expect(steps([A, B, C, D], [{ ...A, edges: [{ from: 'a', to: 'b' }] }, B, C, D], [B, C, D, moved])).toEqual([B, C, D, { ...moved, edges: [{ from: 'a', to: 'b' }] }]);
    expect(steps([A, B, C, D], [B, C, D, moved], [B, C, D])).toEqual([B, C, D]);
    expect(steps([A, B, C, D], [B, C, D], [B, C, D, moved])).toEqual([B, C, D]);
  });

  it('the last one wins when both change the same cell or word', () => {
    expect(steps([{ ids: ['a', 'b'], text: 'P' }], [{ ids: ['a', 'x'], text: 'P' }], [{ ids: ['a', 'y'], text: 'P' }])).toEqual([{ ids: ['a', 'y'], text: 'P' }]);
  });

  it('adds only what is missing to a list both created', () => {
    const start: JsonObject = { type: 'flow', nodes: [] };
    const [ana, beto] = people(2, start);
    if (!ana || !beto) throw new Error('two people');
    change(ana, start, { ...start, tags: ['uno', 'dos'] });
    exchange([ana, beto]);
    change(beto, start, { ...start, tags: ['uno', 'tres', 'tres'] });
    exchange([ana, beto]);
    const tags = listAt(agreed([ana, beto]).tags);
    expect([...tags].sort()).toEqual(['dos', 'tres', 'tres', 'uno']);
  });
});

describe('what one person empties while another adds to it', () => {
  const START_ALL: JsonObject = {
    type: 'flow',
    format: 2,
    colors: { marca: '#c33c00' },
    styles: { '.viejo': { order: 1, opacity: 0.5 } },
    nodes: [],
    animate: { steps: [A] },
  };
  const { colors = null, styles = null, animate = null, ...rest } = START_ALL;

  it.each([
    ['at the same time', apart],
    ['on a copy that is behind', late],
  ])('keeps the new style, colour and step %s', (_name, merge) => {
    const nuevo = { order: 2, opacity: 0.2 };
    expect(merge(START_ALL, { ...rest, colors, animate }, { ...START_ALL, styles: { '.viejo': { order: 1, opacity: 0.5 }, '.nuevo': nuevo } })).toEqual({ ...rest, colors, animate, styles: { '.nuevo': nuevo } });
    expect(merge(START_ALL, { ...rest, styles, animate }, { ...START_ALL, colors: { marca: '#c33c00', papel: '#ffffff' } })).toEqual({ ...rest, styles, animate, colors: { papel: '#ffffff' } });
    expect(merge(START_ALL, { ...rest, colors, styles }, { ...START_ALL, animate: { steps: [A, B] } })).toEqual({ ...rest, colors, styles, animate: { steps: [B] } });
  });

  it('leaves nothing behind when nobody adds, also in a page', () => {
    expect(apart(START_ALL, rest, START_ALL)).toEqual(rest);
    const pages = (diagram: JsonObject): JsonObject => ({ type: 'pages', pages: [{ id: 'p', name: 'P', diagram }] });
    expect(apart(pages(START_ALL), pages(rest), pages(START_ALL))).toEqual(pages(rest));
  });

  it('keeps an animation that only says it is there, before and after another was removed', () => {
    const plain: JsonObject = { type: 'flow', nodes: [] };
    const automatic = { ...plain, animate: {} };
    expect(sync.readDoc(sync.docFromJson(automatic))).toEqual(automatic);
    const [doc] = people(1, withSteps([A]));
    if (!doc) throw new Error('one person');
    change(doc, withSteps([A]), plain);
    expect(sync.readDoc(doc).animate).toBeUndefined();
    change(doc, sync.readDoc(doc), automatic);
    expect(sync.readDoc(doc).animate).toEqual({});
    change(doc, automatic, plain);
    expect(sync.readDoc(doc).animate).toBeUndefined();
  });
});

it('puts back the steps of a list two people created at the same time', () => {
  const start: JsonObject = { type: 'flow', nodes: [], animate: {} };
  const docs = people(2, start);
  docs.forEach((doc, i) => change(doc, start, { ...start, animate: { steps: [i === 0 ? A : B] } }));
  exchange(docs);
  expect(docs.map((doc) => sync.restoreLost(doc)).filter(Boolean)).toHaveLength(1);
  exchange(docs);
  const steps = stepsIn(agreed(docs));
  expect(steps).toHaveLength(2);
  expect(steps).toEqual(expect.arrayContaining([A, B]));
});

it('leaves the steps that did not change as they are in the shared document', () => {
  const [doc] = people(1, withSteps([A, B, C, D]));
  if (!doc) throw new Error('one person');
  const live = (): Y.Array<Y.Map<unknown>> => (doc.getMap(DOC_ROOT).get('animate') as Y.Map<Y.Array<Y.Map<unknown>>>).get('steps') as Y.Array<Y.Map<unknown>>;
  const [, b, c, d] = live().toArray();
  const next = [B, { ...C, seconds: 2 }, { ids: ['n'], text: 'Nuevo' }, D];
  change(doc, withSteps([A, B, C, D]), withSteps(next));
  expect(stepsOf(doc)).toEqual(next);
  expect(live().get(0)).toBe(b);
  expect(live().get(1)).toBe(c);
  expect(live().get(3)).toBe(d);
});

/** Numbers from 0 to 1, always the same ones for a seed (mulberry32). */
function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('random edits', () => {
  const PAIRS = 3000;

  interface Edits {
    steps: JsonObject[];
    deleted: Set<string>;
    added: string[];
    edited: Set<string>;
    moved: boolean;
  }

  const textOf = (step: Json): string => (isObject(step) ? String(step.text) : '');

  /** One to four edits by `who`, each on a step of its own. */
  function edit(random: () => number, start: JsonObject[], who: string, canMove: boolean): Edits {
    const pick = (n: number): number => Math.floor(random() * n);
    const out: Edits = { steps: structuredClone(start), deleted: new Set(), added: [], edited: new Set(), moved: false };
    const free = new Set(start.map(textOf));
    for (let n = 1 + pick(4); n > 0; n--) {
      const candidates = [...free];
      const text = candidates[pick(candidates.length)];
      const at = out.steps.findIndex((s) => s.text === text);
      const step = out.steps[at];
      const kind = pick(canMove ? 4 : 3);
      if (kind === 0 || !step || text === undefined) {
        const added = `${who} agrega ${n}`;
        out.steps.splice(pick(out.steps.length + 1), 0, { ids: [`${who}${n}`], text: added, seconds: 1 + pick(3) });
        out.added.push(added);
        continue;
      }
      free.delete(text);
      if (kind === 1) {
        out.steps.splice(at, 1);
        out.deleted.add(text);
      } else if (kind === 2) {
        step[who] = true;
        step.ids = [...listAt(step.ids), `de-${who}`];
        out.edited.add(text);
      } else {
        out.steps.splice(at, 1);
        out.steps.splice(pick(out.steps.length + 1), 0, step);
        out.moved = true;
      }
    }
    return out;
  }

  const startOf = (random: () => number): JsonObject[] =>
    Array.from({ length: Math.floor(random() * 8) }, (_x, i) => ({ ids: [`n${i}`], text: `Paso ${i}`, seconds: 1 + Math.floor(random() * 3) }));

  /** Nothing nobody deleted is lost, nothing is repeated and, unless `loose`, deletes and edits of everyone are there. */
  function check(merged: Json[], start: JsonObject[], everyone: [string, Edits][], loose: boolean): void {
    const texts = merged.map(textOf);
    const deleted = new Set(everyone.flatMap(([, e]) => [...e.deleted]));
    const expected = [...start.map(textOf).filter((t) => !deleted.has(t)), ...everyone.flatMap(([, e]) => e.added)];
    expect(new Set(texts).size).toBe(texts.length);
    expect(texts).toEqual(expect.arrayContaining(expected));
    if (loose) return;
    expect(texts).toHaveLength(expected.length);
    for (const [who, edits] of everyone) {
      for (const step of merged) {
        if (!isObject(step) || !edits.edited.has(textOf(step))) continue;
        expect(step[who]).toBe(true);
        expect(listAt(step.ids).filter((id) => id === `de-${who}`)).toHaveLength(1);
      }
    }
  }

  it(`${PAIRS} pairs made on a copy that is behind`, () => {
    const random = randomFrom(20261224);
    for (let n = 0; n < PAIRS; n++) {
      const start = startOf(random);
      const ana = edit(random, start, 'ana', true);
      const beto = edit(random, start, 'beto', true);
      const merged = stepsIn(late(withSteps(start), withSteps(ana.steps), withSteps(beto.steps)));
      check(merged, start, [['ana', ana], ['beto', beto]], false);
    }
  });

  it(`${PAIRS} pairs made at the same time, one of them moving steps`, () => {
    const random = randomFrom(7);
    for (let n = 0; n < PAIRS; n++) {
      const start = startOf(random);
      const ana = edit(random, start, 'ana', n % 2 === 0);
      const beto = edit(random, start, 'beto', false);
      const merged = stepsIn(apart(withSteps(start), withSteps(ana.steps), withSteps(beto.steps)));
      check(merged, start, [['ana', ana], ['beto', beto]], ana.moved);
    }
  });

  it('three people at the same time', () => {
    const random = randomFrom(99);
    for (let n = 0; n < 1000; n++) {
      const start = startOf(random);
      const everyone = ['ana', 'beto', 'caro'].map((who): [string, Edits] => [who, edit(random, start, who, false)]);
      check(stepsIn(apart(withSteps(start), ...everyone.map(([, e]) => withSteps(e.steps)))), start, everyone, false);
    }
  });

  it('one person alone gets exactly what they wrote, also with equal items and nested lists', () => {
    const random = randomFrom(3);
    const value = (depth: number): Json => {
      const r = Math.floor(random() * (depth > 0 ? 6 : 3));
      if (r < 3) return ['a', 'b', 1][r] ?? null;
      if (r === 3) return list(depth - 1);
      return { ids: list(0), ...(r === 5 ? { then: list(depth - 1) } : { text: random() < 0.5 ? 'uno' : 'dos' }) };
    };
    const list = (depth: number): Json[] => Array.from({ length: Math.floor(random() * 5) }, () => value(depth));
    for (let n = 0; n < PAIRS; n++) {
      const start = withSteps(list(2));
      const next = withSteps([...list(1), ...stepsIn(start).filter(() => random() < 0.7), ...list(1)]);
      const [doc] = people(1, start);
      if (!doc) throw new Error('one person');
      change(doc, start, next);
      expect(sameDoc(sync.readDoc(doc), next)).toBe(true);
    }
  });
});

it('merges a list of 500 steps in a few milliseconds when little changed', () => {
  const start = Array.from({ length: 500 }, (_x, i): JsonObject => ({ ids: [`n${i}`, `m${i}`], text: `Paso ${i}`, seconds: 2 }));
  const theirs = start.map((s, i) => (i === 10 ? { ...s, text: 'Otro' } : s)).filter((_s, i) => i !== 400);
  const mine = [...start.map((s, i) => (i === 480 ? { ...s, seconds: 9 } : s)), D].filter((_s, i) => i !== 20);
  expectBestTime(25, () => {
    const [doc] = people(1, withSteps(start));
    if (!doc) throw new Error('one person');
    change(doc, withSteps(start), withSteps(theirs));
    const from = performance.now();
    change(doc, withSteps(start), withSteps(mine));
    const time = performance.now() - from;
    expect(stepsOf(doc)).toHaveLength(499);
    return time;
  });
});
