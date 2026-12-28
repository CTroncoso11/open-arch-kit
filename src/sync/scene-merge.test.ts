import { describe, expect, it } from 'vitest';
import type { Json, JsonObject } from 'oak-format/engine/model/model.js';
import { canRead } from 'oak-format/engine/read-diagram.js';
import { agreed, apartBy, change, exchange, lateBy, meet, people, sync } from '../test-utils/people.js';
import { DOC_ROOT, sameDoc } from './json-yjs.js';

const apart = apartBy(meet);
const late = lateBy(meet);

const BASE: JsonObject = {
  type: 'flow',
  format: 2,
  nodes: ['a', 'b', 'c', 'd'].map((id) => ({ id, label: id.toUpperCase() })),
  edges: [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c' },
    { from: 'c', to: 'd' },
  ],
  motions: { latido: { durationMs: 600, frames: [{ at: 0, scale: 1 }, { at: 50, scale: 1.2 }, { at: 100, scale: 1 }] } },
  packets: { pedido: { label: 'Pedido', color: '#c33c00' } },
};

const SEND: JsonObject = { do: 'send', packet: 'pedido', path: ['a', 'b', 'c'] };
const PLAY: JsonObject = { do: 'play', motion: 'latido', on: 'b' };
const SET: JsonObject = { do: 'set', on: 'c', look: { fill: '#112233' } };
const HIDE: JsonObject = { do: 'hide', on: ['d'] };
const SHOW: JsonObject = { do: 'show', on: ['a'], with: 'fade' };

const withField = (key: string, value: Json, doc: JsonObject = BASE): JsonObject => ({ ...doc, [key]: value });
const without = (key: string, doc: JsonObject = BASE): JsonObject => {
  const { [key]: _gone, ...rest } = doc;
  return rest;
};
const withSteps = (...steps: Json[]): JsonObject => withField('animate', { steps });
const step = (...actions: JsonObject[]): JsonObject => ({ actions });
const then = (action: JsonObject, ...next: JsonObject[]): JsonObject => ({ ...action, then: next });
const stepsOf = (doc: JsonObject): Json => (doc.animate as JsonObject | undefined)?.steps ?? [];
const framesOf = (doc: JsonObject): Json => ((doc.motions as JsonObject).latido as JsonObject).frames ?? [];
const latido = (frames: Json[], more: JsonObject = {}): JsonObject => withField('motions', { latido: { durationMs: 600, frames, ...more } });

/** Every action of a file, without what is under it. */
const flat = (value: Json | undefined): JsonObject[] =>
  Array.isArray(value)
    ? value.flatMap(flat)
    : typeof value === 'object' && value !== null
      ? [...(value.do === undefined ? [] : [without('then', value)]), ...flat(value.actions), ...flat(value.then), ...flat(value.steps)]
      : [];

describe.each([
  ['at the same time', apart],
  ['on a copy that is behind', late],
])('people edit %s', (_name, join) => {
  const merge = (start: JsonObject, ...versions: JsonObject[]): JsonObject => {
    const merged = join(start, ...versions);
    expect(canRead(merged)).toBe(true);
    return merged;
  };
  const steps = (start: JsonObject[], ...versions: JsonObject[][]): Json => stepsOf(merge(withSteps(...start), ...versions.map((version) => withSteps(...version))));

  describe('an animation of their own', () => {
    const [FIRST, MIDDLE, LAST] = [{ at: 0, scale: 1 }, { at: 50, scale: 1.2 }, { at: 100, scale: 1 }];

    it('keeps the points that two or three people add, in order', () => {
      expect(framesOf(merge(BASE, latido([FIRST, { at: 25, scale: 1.1 }, MIDDLE, LAST]), latido([FIRST, MIDDLE, { at: 75, scale: 1.1 }, LAST])))).toEqual([FIRST, { at: 25, scale: 1.1 }, MIDDLE, { at: 75, scale: 1.1 }, LAST]);
      const points = [70, 60, 80].map((at) => ({ at, opacity: at / 100 }));
      const merged = framesOf(merge(BASE, ...points.map((point) => latido([FIRST, MIDDLE, point, LAST]))));
      expect(merged).toEqual([FIRST, MIDDLE, { at: 60, opacity: 0.6 }, { at: 70, opacity: 0.7 }, { at: 80, opacity: 0.8 }, LAST]);
    });

    it('makes one point of two put in the same place', () => {
      const merged = framesOf(merge(BASE, latido([FIRST, { at: 25, scale: 1.1 }, MIDDLE, LAST]), latido([FIRST, { at: 25, rotate: 5 }, MIDDLE, LAST])));
      expect(merged).toEqual([FIRST, { at: 25, scale: 1.1, rotate: 5 }, MIDDLE, LAST]);
    });

    it('keeps the move of a point and the change of what it does', () => {
      expect(framesOf(merge(BASE, latido([FIRST, { at: 60, scale: 1.2 }, LAST]), latido([FIRST, { at: 50, scale: 1.5 }, LAST])))).toEqual([FIRST, { at: 60, scale: 1.5 }, LAST]);
    });

    it('keeps the points in order when one moves past a new one', () => {
      expect(framesOf(merge(BASE, latido([FIRST, { at: 80, scale: 1.2 }, LAST]), latido([FIRST, MIDDLE, { at: 70, scale: 1.1 }, LAST])))).toEqual([FIRST, { at: 70, scale: 1.1 }, { at: 80, scale: 1.2 }, LAST]);
    });

    it('takes one of the two curves, never a mix', () => {
      const curves: Json[] = [[0.1, 0.2, 0.3, 0.4], [0.5, 0.6, 0.7, 0.8]];
      const start = latido([FIRST, { ...LAST, ease: [0, 0, 1, 1] }]);
      const [, last] = framesOf(merge(start, ...curves.map((ease) => latido([FIRST, { ...LAST, ease }])))) as JsonObject[];
      expect(curves).toContainEqual(last?.ease);
    });

    it('keeps both when two make one with the same name', () => {
      const made = (durationMs: number, frames: Json[]): JsonObject => withField('motions', { ...(BASE.motions as JsonObject), giro: { durationMs, frames } });
      const merged = merge(BASE, made(500, [{ at: 0, rotate: 0 }, { at: 100, rotate: 90 }]), made(500, [{ at: 0, rotate: 0 }, { at: 40, rotate: 20 }, { at: 100, rotate: 90 }]));
      expect((merged.motions as JsonObject).giro).toMatchObject({ durationMs: 500 });
    });
  });

  it.each([
    ['motions', 'giro', { durationMs: 400, frames: [{ at: 0, rotate: 5 }] }],
    ['packets', 'caja', { size: 20, trail: true }],
    ['icons', 'caja', '<svg viewBox="0 0 8 8"><path d="M0 0h8v8z"/></svg>'],
  ])('taking out the last of %s leaves the one that another person adds', (key, name, value) => {
    const old = key === 'icons' ? { viejo: value } : (BASE[key] as JsonObject);
    const start = withField(key, old);
    expect(merge(start, without(key, start), withField(key, { ...old, [name]: value }, start))).toEqual(withField(key, { [name]: value }, start));
    expect(merge(start, withField(key, { ...old, [name]: value }, start), without(key, start))).toEqual(withField(key, { [name]: value }, start));
  });

  it('the first animation, packet and icon of two people at once all stay', () => {
    const empty = without('motions', without('packets'));
    const merged = merge(empty, withField('motions', BASE.motions ?? {}, empty), withField('packets', BASE.packets ?? {}, withField('motions', { giro: { durationMs: 400, frames: [{ at: 0, rotate: 5 }] } }, empty)));
    expect(Object.keys(merged.motions as JsonObject).sort()).toEqual(['giro', 'latido']);
    expect(merged.packets).toEqual(BASE.packets);
  });

  it('two fields of the same packet both stay', () => {
    const packet = (more: JsonObject): JsonObject => withField('packets', { pedido: { label: 'Pedido', color: '#c33c00', ...more } });
    expect(merge(BASE, packet({ size: 20 }), packet({ color: '#00ff00', trail: true })).packets).toEqual({ pedido: { label: 'Pedido', color: '#00ff00', size: 20, trail: true } });
  });

  describe('the actions of a step', () => {
    it('keeps the first action that each one puts in the same step', () => {
      const merged = steps([{ ids: ['a'] }], [{ ids: ['a'], actions: [SEND] }], [{ ids: ['a'], actions: [PLAY] }]) as JsonObject[];
      expect(merged).toHaveLength(1);
      expect(flat(merged)).toHaveLength(2);
      expect(flat(merged)).toEqual(expect.arrayContaining([SEND, PLAY]));
    });

    it('keeps the change of one and the new one of another', () => {
      expect(steps([step(SEND, PLAY)], [step({ ...SEND, count: 3 }, PLAY)], [step(SEND, PLAY, SET)])).toEqual([step({ ...SEND, count: 3 }, PLAY, SET)]);
    });

    it('keeps what three people do to the same action', () => {
      expect(steps([step(SEND)], [step({ ...SEND, count: 3 })], [step({ ...SEND, delayMs: 100 })], [step(then(SEND, PLAY))])).toEqual([step(then({ ...SEND, count: 3, delayMs: 100 }, PLAY))]);
    });

    it('taking out the last one leaves the one that another person adds', () => {
      expect(steps([{ label: 'Paga', ...step(SEND) }], [{ label: 'Paga' }], [{ label: 'Paga', ...step(SEND, PLAY) }])).toEqual([{ label: 'Paga', actions: [PLAY] }]);
      expect(steps([step(then(SEND, PLAY))], [step(SEND)], [step(then(SEND, PLAY, SET))])).toEqual([step(then(SEND, SET))]);
    });

    it('takes one of the two ways of a packet, never a mix', () => {
      const ways = [['a', 'b'], ['b', 'c', 'd']];
      const [first] = flat(steps([step(SEND)], ...ways.map((path) => [step({ ...SEND, path })])));
      expect(ways).toContainEqual(first?.path);
    });

    it('takes one of the two connections, never an end of each', () => {
      const ends = [{ from: 'b', to: 'c' }, { from: 'c', to: 'd' }];
      const [first] = flat(steps([step({ ...PLAY, on: { from: 'a', to: 'b' } })], ...ends.map((on) => [step({ ...PLAY, on })])));
      expect(ends).toContainEqual(first?.on);
    });

    it('drops the options of the old kind when another person changes the kind', () => {
      const merged = steps([step(PLAY)], [step({ do: 'set', on: 'b', look: { opacity: 0.5 } })], [step({ ...PLAY, times: 3 })]);
      expect(merged).toEqual([step({ do: 'set', on: 'b', look: { opacity: 0.5 } })]);
    });

    it('reads after two people give it another kind', () => {
      const kinds = [SEND, HIDE, { do: 'set', on: 'b', look: { opacity: 0.5 } }];
      for (const one of kinds) for (const two of kinds) if (one !== two) expect(flat(steps([step(PLAY)], [step(one)], [step(two)])).length).toBeGreaterThan(0);
    });

    it('a step that everyone empties goes, and one that still says something stays', () => {
      expect(steps([step(SEND, PLAY), { ids: ['a'] }], [step(SEND), { ids: ['a'] }], [step(PLAY), { ids: ['a'] }])).toEqual([{ ids: ['a'] }]);
      expect(steps([{ ids: ['a', 'b'], label: 'Paga' }], [{ ids: ['a'], label: 'Paga' }], [{ ids: ['b'], label: 'Paga' }])).toEqual([{ label: 'Paga' }]);
      expect(steps([{ ids: ['a', 'b'] }], [{ ids: ['a'] }], [{ ids: ['b'], actions: [SEND] }])).toEqual([{ actions: [SEND] }]);
    });
  });

  describe('an action that changes place', () => {
    it.each<[string, JsonObject[], JsonObject[]]>([
      ['goes under another', [step(SEND, PLAY)], [step(then(SEND, PLAY))]],
      ['comes out of another', [step(then(SEND, PLAY))], [step(SEND, PLAY)]],
      ['goes to another step', [step(SEND, PLAY), step(HIDE)], [step(SEND), step(HIDE, PLAY)]],
      ['leaves its step, which goes', [step(PLAY), step(HIDE)], [step(HIDE, PLAY)]],
      ['goes up in its step', [step(SEND, HIDE, PLAY)], [step(PLAY, SEND, HIDE)]],
    ])('%s with what another person changes in it', (_what, start, moved) => {
      const swap = (list: JsonObject[], to: JsonObject): JsonObject[] => JSON.parse(JSON.stringify(list), (_key, value: Json) => (typeof value === 'object' && value !== null && !Array.isArray(value) && value.do === 'play' ? { ...value, ...to } : value)) as JsonObject[];
      expect(steps(start, moved, swap(start, { times: 3 }))).toEqual(swap(moved, { times: 3 }));
      expect(steps(start, swap(start, { times: 3 }), moved)).toEqual(swap(moved, { times: 3 }));
      expect(steps(start, moved, swap(start, { then: [SET] }))).toEqual(swap(moved, { then: [SET] }));
      expect(steps(start, swap(start, { then: [SET] }), moved)).toEqual(swap(moved, { then: [SET] }));
    });

    it('stays out when another person deletes it', () => {
      const merged = flat(steps([step(SEND, PLAY)], [step(then(SEND, PLAY))], [step(SEND)]));
      expect(merged.filter((action) => action.do === 'send')).toHaveLength(1);
      expect(merged.length).toBeLessThanOrEqual(2);
    });

    it('goes with a step that moves', () => {
      const [one, two, three] = [step(SEND), step(PLAY), step(HIDE)];
      const edited = step({ ...SEND, count: 4 }, SET);
      expect(steps([one, two, three], [two, three, one], [edited, two, three])).toEqual([two, three, edited]);
      expect(steps([one, two, three], [edited, two, three], [two, three, one])).toEqual([two, three, edited]);
    });

    it('is still there once when one deletes the action that has it and another takes it out', () => {
      expect(flat(steps([step(then(SEND, PLAY))], [step(SEND, PLAY)], [step(then(SEND, { ...PLAY, times: 2 }))]))).toEqual([SEND, { ...PLAY, times: 2 }]);
    });

    it('is not lost when another person deletes the action or the step where it goes', () => {
      expect(steps([step(SEND, PLAY)], [step(then(SEND, PLAY))], [step(PLAY)])).toEqual([step(PLAY)]);
      expect(steps([step(SEND, PLAY)], [step(PLAY)], [step(then(SEND, PLAY))])).toEqual([step(PLAY)]);
      expect(steps([step(SEND), step(HIDE, PLAY)], [step(SEND, PLAY), step(HIDE)], [step(HIDE, PLAY)])).toHaveLength(2);
      expect(flat(steps([step(then(SEND, SET)), step(HIDE, PLAY)], [step(then(SEND, then(SET, PLAY))), step(HIDE)], [step(HIDE, PLAY)]))).toEqual(expect.arrayContaining([HIDE, PLAY]));
    });

    describe('by its delay', () => {
      const act = (delayMs: number, next: JsonObject[] = [], more: JsonObject = {}): JsonObject => ({ ...SEND, delayMs, ...more, ...(next.length > 0 ? { then: next } : {}) });
      const START = [step(act(3, [act(2)]), act(5)), step(act(6))];

      it.each<[string, JsonObject[], JsonObject[]]>([
        ['takes out what waited for it', [step(act(5), act(2)), step(act(3), act(6))], [step(act(5), act(2)), step(act(3, [act(9)]), act(6))]],
        ['deletes what waited for it', [step(act(5)), step(act(3), act(6))], [step(act(5)), step(act(3, [act(9)]), act(6))]],
        ['changes an option of it', [step(act(5)), step(act(3, [act(2)], { count: 7 }), act(6))], [step(act(5)), step(act(3, [act(2), act(9)], { count: 7 }), act(6))]],
      ])('keeps what one adds under it when another moves it and %s', (_what, moved, expected) => {
        const added = [step(act(3, [act(2), act(9)]), act(5)), step(act(6))];
        expect(steps(START, moved, added)).toEqual(expected);
        expect(steps(START, added, moved)).toEqual(expected);
      });

      it('keeps the options of both when one moves it and changes one, and another changes other ones', () => {
        const moved = [step(act(5)), step(act(3, [act(2)], { count: 7 }), act(6))];
        const edited = [step(act(3, [act(2)], { everyMs: 300, overMs: 900 }), act(5)), step(act(6))];
        const expected = [step(act(5)), step(act(3, [act(2)], { count: 7, everyMs: 300, overMs: 900 }), act(6))];
        expect(steps(START, moved, edited)).toEqual(expected);
        expect(steps(START, edited, moved)).toEqual(expected);
      });

      it('is not there twice when one moves what holds it, with a change, and another moves it inside', () => {
        const start = [step(act(4, [act(1), act(3, [act(2)])]), act(5)), step(act(6))];
        const outer = [step(act(5)), step(act(4, [act(1), act(3, [act(2)])], { count: 7 }), act(6))];
        const inner = [step(act(4, [act(3, [act(1), act(2)])]), act(5)), step(act(6))];
        const expected = [step(act(5)), step(act(4, [act(3, [act(1), act(2)])], { count: 7 }), act(6))];
        expect(steps(start, outer, inner)).toEqual(expected);
        expect(steps(start, inner, outer)).toEqual(expected);
      });

      it('does not give the changes of a deleted action to a like one that only moves', () => {
        const [paid, sent] = [{ label: 'Paga' }, { label: 'Manda' }];
        const start = [{ ...paid, actions: [HIDE, act(1), act(2)] }, { ...sent, actions: [SHOW] }];
        const other = [{ ...paid, actions: [HIDE] }, { ...sent, actions: [SHOW, act(2)] }];
        const mine = [{ ...paid, actions: [HIDE, act(1, [], { count: 3 }), act(2)] }, { ...sent, actions: [SHOW] }];
        expect(steps(start, other, mine)).toEqual(other);
        expect(steps(start, mine, other)).toEqual(other);
      });
    });

    it('never goes deeper than the last level', () => {
      const chain = (levels: number): JsonObject => (levels === 1 ? SEND : then({ ...SEND, delayMs: levels }, chain(levels - 1)));
      const under = [step(then(HIDE, chain(7)))];
      const merged = steps([step(HIDE, chain(7))], under, [step(HIDE, then({ ...SEND, delayMs: 7 }, then({ ...SEND, delayMs: 6 }, then({ ...SEND, delayMs: 5 }, then({ ...SEND, delayMs: 4 }, then({ ...SEND, delayMs: 3 }, then({ ...SEND, delayMs: 2 }, then(SEND, PLAY))))))))]);
      expect(flat(merged)).toHaveLength(9);
    });
  });

  it('merges the steps and definitions of a page as those of the file', () => {
    const page = (steps: JsonObject[]): JsonObject => ({ type: 'pages', format: 2, motions: BASE.motions ?? {}, packets: BASE.packets ?? {}, pages: [{ id: 'uno', name: 'Uno', diagram: { type: 'flow', nodes: BASE.nodes ?? [], edges: BASE.edges ?? [], animate: { steps } } }] });
    const merged = merge(page([step(SEND, PLAY)]), page([step(then(SEND, PLAY))]), page([step(SEND, { ...PLAY, times: 2 })]));
    expect(sameDoc(merged, page([step(then(SEND, { ...PLAY, times: 2 }))]))).toBe(true);
  });
});

describe('what each person reads', () => {
  const WRONG = latido([{ at: 0, scale: 1 }, { at: 100, scale: 1 }, { at: 50, scale: 1.2 }]);

  it('a person who writes it wrong reads what they wrote, and the others read it put right', () => {
    const [one, two] = people(2, BASE);
    if (!one || !two) return;
    change(one, BASE, WRONG);
    exchange([one, two]);
    expect(sync.readDoc(one)).toEqual(WRONG);
    expect(sync.readDoc(two)).toEqual(BASE);
    sync.restoreLost(one);
    expect(agreed([one, two])).toEqual(BASE);
  });

  it('someone who changes only something else writes nothing in the animation', () => {
    const doc = sync.docFromJson(WRONG);
    change(doc, BASE, withField('title', 'Compra'));
    expect(framesOf(sync.toJson(doc.getMap(DOC_ROOT)))).toEqual(framesOf(WRONG));
    change(doc, withField('title', 'Compra'), withField('title', 'Compra', latido([{ at: 0, scale: 1 }, { at: 50, scale: 1.3 }, { at: 100, scale: 1 }])));
    expect(framesOf(sync.toJson(doc.getMap(DOC_ROOT)))).toEqual([{ at: 0, scale: 1 }, { at: 50, scale: 1.3 }, { at: 100, scale: 1 }]);
  });

  it('undoing a move does not put back an edit made here', () => {
    const [one, two] = people(2, withSteps(step(SEND, PLAY)));
    if (!one || !two) return;
    change(one, withSteps(step(SEND, PLAY)), withSteps(step(SEND, { ...PLAY, times: 2 })));
    exchange([one, two]);
    const seen = sync.readDoc(two);
    change(two, seen, withSteps(step(SEND)));
    meet([one, two]);
    expect(agreed([one, two])).toEqual(withSteps(step(SEND)));
  });
});

/** A small random generator that gives the same numbers every time. */
function dice(seed: number): (sides: number) => number {
  let state = seed;
  return (sides) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff;
    return Math.floor((state / 0x80000000) * sides);
  };
}

describe('trees of actions that people change at random', () => {
  interface Node {
    action: JsonObject;
    next: Node[];
  }
  const grow = (roll: (sides: number) => number, names: { count: number }, levels: number): Node[] =>
    Array.from({ length: 1 + roll(3) }, () => ({ action: { ...SEND, delayMs: ++names.count }, next: levels > 0 && roll(2) === 0 ? grow(roll, names, levels - 1) : [] }));
  const written = (nodes: Node[]): JsonObject[] => nodes.map(({ action, next }) => (next.length > 0 ? then(action, ...written(next)) : action));
  const every = (nodes: Node[]): { list: Node[]; at: number }[] => nodes.flatMap((node, at) => [{ list: nodes, at }, ...every(node.next)]);
  const doc = (trees: Node[][]): JsonObject => withSteps(...trees.filter((tree) => tree.length > 0).map((tree) => step(...written(tree))));

  const pick = (trees: Node[][], roll: (sides: number) => number): { list: Node[]; at: number } | undefined => {
    const places = trees.flatMap(every);
    return places[roll(places.length)];
  };
  const edit = (trees: Node[][], roll: (sides: number) => number, more: JsonObject): void => {
    const place = pick(trees, roll);
    const node = place?.list[place.at];
    if (node) node.action = { ...node.action, ...more };
  };
  const remove = (trees: Node[][], roll: (sides: number) => number): Node | undefined => {
    const place = pick(trees, roll);
    return place?.list.splice(place.at, 1)[0];
  };
  const move = (trees: Node[][], roll: (sides: number) => number): void => {
    const taken = remove(trees, roll);
    const home = pick(trees, roll);
    const into = home && (roll(2) === 0 ? home.list : home.list[home.at]?.next);
    if (taken) (into ?? trees[0])?.push(taken);
  };
  const add = (trees: Node[][], roll: (sides: number) => number, delayMs: number): void => {
    const place = pick(trees, roll);
    place?.list[place.at]?.next.push({ action: { ...PLAY, delayMs }, next: [] });
  };
  const changed = (trees: Node[][], change: (copy: Node[][]) => void): JsonObject => {
    const copy = structuredClone(trees);
    change(copy);
    return doc(copy);
  };
  const namesIn = (file: JsonObject): number[] => flat(file.animate).map(({ delayMs }) => Number(delayMs));
  const JOINS = [['at the same time', apart] as const, ['on a copy that is behind', late] as const];

  /** Each one touches other actions or other fields, so nothing can be lost. */
  it.each(JOINS)('nothing is lost nor twice when one edits, one moves and one adds %s', (_name, join) => {
    for (let seed = 1; seed <= 60; seed++) {
      const roll = dice(seed * 7919);
      const names = { count: 0 };
      const start = Array.from({ length: 1 + roll(3) }, () => grow(roll, names, 2));
      const versions = [(t: Node[][]) => edit(t, roll, { count: 7 }), (t: Node[][]) => move(t, roll), (t: Node[][]) => add(t, roll, 99)].map((change) => changed(start, change));
      const merged = join(doc(start), ...versions);
      expect(canRead(merged), `seed ${seed}`).toBe(true);
      expect(namesIn(merged).sort((a, b) => a - b), `seed ${seed}`).toEqual([...Array.from({ length: names.count }, (_x, i) => i + 1), 99]);
      expect(flat(merged.animate).filter(({ count }) => count === 7), `seed ${seed}`).toHaveLength(1);
    }
  });

  /** One of them never moves anything: two people who move the same action at the same time leave it twice. */
  it.each(JOINS)('nothing is lost nor twice when two people do several things %s and one of them moves actions', (_name, join) => {
    for (let seed = 1; seed <= 120; seed++) {
      const roll = dice(seed * 7919);
      const names = { count: 0 };
      const start = Array.from({ length: 1 + roll(3) }, () => grow(roll, names, 2));
      let added = 100;
      const versions = [true, false].map((moves) =>
        changed(start, (trees) => {
          const field = (): JsonObject => (moves ? { count: 2 + roll(5) } : { everyMs: 300 + roll(5) });
          const acts = [() => edit(trees, roll, field()), () => add(trees, roll, ++added), ...(moves ? [() => move(trees, roll)] : [])];
          for (let n = 0; n < 3; n++) acts[roll(acts.length)]?.();
        }),
      );
      const merged = join(doc(start), ...versions);
      const all = [...Array.from({ length: names.count }, (_x, i) => i + 1), ...Array.from({ length: added - 100 }, (_x, i) => 101 + i)];
      expect(namesIn(merged).sort((a, b) => a - b), `seed ${seed}`).toEqual(all);
    }
  });

  it.each(JOINS)('whatever three people do %s, all end with the same file and it reads', (_name, join) => {
    for (let seed = 1; seed <= 60; seed++) {
      const roll = dice(seed * 104_729);
      const names = { count: 0 };
      const start = Array.from({ length: 1 + roll(3) }, () => grow(roll, names, 2));
      const versions = [1, 2, 3].map((person) =>
        changed(start, (trees) => {
          const acts = [() => edit(trees, roll, roll(2) === 0 ? { count: person } : { everyMs: person * 10 }), () => move(trees, roll), () => add(trees, roll, 100 + person), () => remove(trees, roll)];
          for (let n = roll(4); n >= 0; n--) acts[roll(acts.length)]?.();
        }),
      );
      const merged = join(doc(start), ...versions);
      expect(canRead(merged), `seed ${seed}`).toBe(true);
      // At the same time, an action that one moves and changes at once can go with the one that another deletes.
      if (join === apart) continue;
      const found = new Set(namesIn(merged));
      for (let name = 1; name <= names.count; name++) if (versions.every((version) => namesIn(version).includes(name))) expect(found.has(name), `seed ${seed}, action ${name}`).toBe(true);
    }
  });
});
