import { describe, expect, it } from 'vitest';
import { topicProblems } from 'oak-format/engine/model/data/topic/place.js';
import type { TopicEvent } from 'oak-format/engine/model/data/types.js';
import type { Json, JsonObject } from 'oak-format/engine/model/model.js';
import { canRead, checkDiagram } from 'oak-format/engine/read-diagram.js';
import { everything } from 'oak-format/engine/test-utils/hostile.js';
import { agreed, apartBy, change, meet, people } from '../test-utils/people.js';
import { healDoc } from './heal.js';

const SEND: JsonObject = { do: 'send', packet: 'pedido', path: ['a', 'b'] };
const HIDE: JsonObject = { do: 'hide', on: ['b'] };
const file = (more: JsonObject): JsonObject => ({
  type: 'flow',
  format: 2,
  nodes: [{ id: 'a' }, { id: 'b' }],
  edges: [{ from: 'a', to: 'b' }],
  packets: { pedido: { label: 'Pedido' } },
  motions: { latido: { durationMs: 500, frames: [{ at: 0, scale: 1 }] } },
  ...more,
});
const withFrames = (...frames: Json[]): JsonObject => file({ motions: { latido: { durationMs: 500, frames } } });
const withSteps = (...steps: Json[]): JsonObject => file({ animate: { steps } });
const chain = (levels: number, end: JsonObject = HIDE): JsonObject => (levels === 1 ? end : { ...SEND, delayMs: levels, then: [chain(levels - 1, end)] });

it('gives back the same file when there is nothing wrong', () => {
  for (const doc of [everything(), file({}), withSteps({ actions: [chain(8)] }), { type: 'flow', nodes: [] }]) expect(healDoc(doc)).toBe(doc);
});

describe('puts right what two right changes leave wrong', () => {
  const action = (wrong: JsonObject, right: JsonObject): [JsonObject, JsonObject] => [withSteps({ actions: [wrong] }), withSteps({ actions: [right] })];
  it.each<[string, [JsonObject, JsonObject]]>([
    ['points out of order', [withFrames({ at: 0, x: 1 }, { at: 90, x: 2 }, { at: 40, x: 3 }), withFrames({ at: 0, x: 1 }, { at: 40, x: 3 }, { at: 90, x: 2 })]],
    ['two points in one place', [withFrames({ at: 0, x: 1 }, { at: 40, x: 2, y: 1 }, { at: 40, x: 3 }), withFrames({ at: 0, x: 1 }, { at: 40, x: 3, y: 1 })]],
    ['an option of another kind', action({ ...HIDE, times: 3, motion: 'latido' }, HIDE)],
    ['one piece where a list goes', action({ do: 'show', on: 'b' }, { do: 'show', on: ['b'] })],
    ['a list where one piece goes', action({ do: 'play', motion: 'latido', on: ['b'] }, { do: 'play', motion: 'latido', on: 'b' })],
    ['a kind without its piece', action({ ...SEND, do: 'play', motion: 'latido' }, SEND)],
    ['one more level', action(chain(9), { ...chain(9), then: [{ ...SEND, delayMs: 8, then: [{ ...SEND, delayMs: 7, then: [{ ...SEND, delayMs: 6, then: [{ ...SEND, delayMs: 5, then: [{ ...SEND, delayMs: 4, then: [{ ...SEND, delayMs: 3, then: [{ ...SEND, delayMs: 2 }, HIDE] }] }] }] }] }] }] })],
    ['a step without anything', [withSteps({ ids: [] }, { ids: ['a'] }, { actions: [] }, {}), withSteps({ ids: ['a'] })]],
    ['an empty list in a step that does something', [withSteps({ ids: [], label: 'Paga' }), withSteps({ label: 'Paga' })]],
  ])('%s', (_name, [wrong, right]) => {
    expect(canRead(wrong)).toBe(false);
    expect(healDoc(wrong)).toEqual(right);
    expect(canRead(right)).toBe(true);
    expect(healDoc(right)).toBe(right);
  });
});

it('puts right the diagrams of the pages', () => {
  const { type, nodes, edges, format, ...definitions } = withSteps();
  const pages = (steps: Json[]): JsonObject => ({ type: 'pages', format: format ?? 2, packets: definitions.packets ?? {}, pages: [{ id: 'p', name: 'P', diagram: { type: type ?? 'flow', nodes: nodes ?? [], edges: edges ?? [], animate: { steps } } }] });
  expect(healDoc(pages([{ ids: [] }, { actions: [{ ...SEND, times: 2 }] }]))).toEqual(pages([{ actions: [SEND] }]));
});

it('leaves any other mistake for people to see', () => {
  const wrong: JsonObject[] = [
    withFrames({ at: 0, x: 1 }, { at: 'mitad', x: 2 }),
    withFrames({ at: 0, x: 1 }, 'nada'),
    withFrames(...Array.from({ length: 21 }, (_x, at) => ({ at }))),
    withSteps({ actions: [{ ...SEND, tiempos: 3 }] }),
    withSteps({ actions: [{ do: 'baila', on: 'b' }] }),
    withSteps({ actions: [{ ...HIDE, overMs: -5 }] }),
    withSteps({ actions: ['nada'] }),
    file({ motions: ['latido'], animate: 'sí' }),
  ];
  for (const doc of wrong) {
    expect(healDoc(doc)).toEqual(doc);
    expect(canRead(doc)).toBe(false);
  }
});

describe('the data of format 3', () => {
  const columns: Json[] = [{ name: 'id', type: 'number' }, { name: 'a', type: 'text' }];
  const heal = (more: JsonObject): JsonObject => {
    const doc = file({ format: 3, ...more });
    const healed = healDoc(doc);
    expect(canRead(healed)).toBe(true);
    expect(healDoc(healed)).toBe(healed);
    return healed;
  };

  it('gives each row the cells of its table, and one row to each key', () => {
    expect(heal({ datasets: { d: { columns, rows: [[1, 'x'], [2], [3, 'z', true], [1, 'y']] } } })).toMatchObject({ datasets: { d: { rows: [[1, 'y'], [2, null], [3, 'z']] } } });
  });

  it('leaves one field of each name in a packet', () => {
    expect(heal({ packets: { pedido: { fields: [{ name: 'a', value: 1 }, { name: 'b', value: 2 }, { name: 'a', value: 3 }] } } })).toMatchObject({ packets: { pedido: { fields: [{ name: 'a', value: 3 }, { name: 'b', value: 2 }] } } });
  });

  it('puts right the actions of the scenarios and of the taps, and joins two taps of a piece', () => {
    const healed = heal({ scenarios: [{ id: 's', steps: [{ ids: [] }, { actions: [{ ...SEND, times: 2 }] }] }], taps: [{ on: 'a', hint: 'hand', actions: [{ ...HIDE, on: 'b' }] }, { on: 'b', actions: [] }, { on: 'a', actions: [SEND] }] });
    expect(healed).toMatchObject({ scenarios: [{ steps: [{ actions: [SEND] }] }], taps: [{ on: 'a', hint: 'hand', actions: [HIDE, SEND] }] });
    expect(healed.taps).toHaveLength(1);
  });

  it('makes a column text again when a cell of another person does not fit in its new type', () => {
    expect(heal({ datasets: { d: { columns: [{ name: 'id', type: 'number' }, { name: 'a', type: 'number' }], rows: [[1, 5], [2, 'dos'], [3, null]] } } })).toMatchObject({
      datasets: { d: { columns: [{ type: 'number' }, { name: 'a', type: 'text' }], rows: [[1, '5'], [2, 'dos'], [3, null]] } },
    });
  });

  it('keeps one place for the camera', () => {
    expect(heal({ animate: { steps: [{ actions: [{ do: 'camera', to: 'b', follow: 'pedido' }] }] } })).toMatchObject({ animate: { steps: [{ actions: [{ do: 'camera', to: 'b' }] }] } });
  });

  it('gives another id to the second row of a box, also in the zones, and to the second shape', () => {
    const row = (path: string): JsonObject => ({ id: 'crear', method: 'POST', path });
    const doc: JsonObject = {
      type: 'architecture',
      format: 3,
      nodes: [],
      zones: [{ id: 'z', title: 'Z', zones: [{ id: 'y', title: 'Y', nodes: [{ id: 'api', title: 'API', endpoints: [row('/a'), row('/b'), row('/a')] }] }] }],
      edges: [],
      shapes: [{ id: 's', kind: 'rect', x: 0, y: 0, width: 10, height: 10 }, { id: 's', kind: 'rect', x: 50, y: 0, width: 10, height: 10 }],
    };
    const healed = healDoc(doc);
    expect(healed).toMatchObject({ zones: [{ zones: [{ nodes: [{ endpoints: [{ id: 'crear', path: '/a' }, { id: 'crear-2', path: '/b' }] }] }] }], shapes: [{ id: 's' }, { id: 's-2', x: 50 }] });
    expect(canRead(healed)).toBe(true);
    expect(healDoc(healed)).toBe(healed);
  });

  const alone = (doc: JsonObject): JsonObject => {
    expect(canRead(doc)).toBe(false);
    const healed = healDoc(doc);
    expect(canRead(healed)).toBe(true);
    expect(healDoc(healed)).toBe(healed);
    return healed;
  };
  const link = (from: string, to: string): JsonObject => ({ from, to, value: 1 });

  it('opens the loops of a Sankey, and keeps its table instead of the links', () => {
    const datasets: JsonObject = { d: { columns, rows: [[1, 'x']] } };
    expect(alone({ type: 'sankey', format: 3, nodes: [{ id: 'a', title: 'A' }, { id: 'a', title: 'B' }], links: [link('a', 'b'), link('b', 'c'), link('c', 'a'), link('b', 'a')] })).toMatchObject({ nodes: [{ id: 'a' }, { id: 'a-2' }], links: [link('a', 'b'), link('b', 'c')] });
    expect(alone({ type: 'sankey', format: 3, datasets, links: [link('a', 'b')], data: { from: 'd', by: 'id', split: 'a' } })).not.toHaveProperty('links');
  });

  it('fits the events and the groups of a topic to its partitions', () => {
    const topic = (more: JsonObject): JsonObject => ({ type: 'topic', format: 3, id: 't', partitions: 2, ...more });
    const event = (more: JsonObject): JsonObject => ({ label: 'e', ...more });
    expect(alone(topic({ events: [event({ partition: 0, offset: 3 }), event({ partition: 5 }), event({ partition: 0, offset: 3 }), event({ partition: 0, offset: 1 })] }))).toMatchObject({
      events: [{ partition: 0, offset: 3 }, { label: 'e' }, { partition: 0 }, { partition: 0 }],
    });
    expect(alone(topic({ events: [event({ partition: 0 })], groups: [{ id: 'g', committed: [4, 0, 0] }, { id: 'g', title: 'Otro', stopMs: 900, backMs: 100 }] })).groups).toEqual([
      { id: 'g', committed: [1, 0] },
      { id: 'g-2', title: 'Otro', stopMs: 900 },
    ]);
  });

  it('leaves every event of a topic in a place that it can have, whatever two people wrote', () => {
    let seed = 7;
    const pick = <T>(from: readonly T[]): T => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return from[Math.floor((seed / 2147483648) * from.length)] as T;
    };
    for (let round = 0; round < 300; round++) {
      const events = Array.from({ length: 12 }, (): JsonObject => ({
        label: 'e',
        ...pick<JsonObject>([{}, { key: 'a' }, { key: 'b' }]),
        ...pick<JsonObject>([{}, {}, { partition: 0 }, { partition: 1 }, { partition: 4 }]),
        ...pick<JsonObject>([{}, {}, { offset: 0 }, { offset: 1 }, { offset: 3 }, { offset: 6 }]),
      }));
      const healed = alone({ type: 'topic', format: 3, id: 't', partitions: 2, events }).events as TopicEvent[];
      expect(topicProblems(healed, 2)).toEqual([]);
    }
  });

  it('gives back the same object when all is right', () => {
    const right = file({ format: 3, datasets: { d: { columns, rows: [[1, null]] } }, taps: [{ on: 'a', actions: [HIDE] }], scenarios: [{ id: 's', steps: [{ actions: [SEND] }] }] });
    expect(healDoc(right)).toBe(right);
  });

  it('keeps both comments with distinct ids', () => {
    const comment = (text: string): JsonObject => ({ id: 'c', x: 0, y: 0, on: 'a', by: 'A', at: '2026-12-26T10:00:00.000Z', text });
    const healed = alone(file({ format: 3, comments: [comment('a'), comment('b')] }));
    expect(healed.comments).toMatchObject([{ id: 'c', text: 'a' }, { id: 'c-2', text: 'b' }]);
  });

  it('drops the actions, steps and taps that name a piece that is gone', () => {
    const doc: JsonObject = {
      type: 'flow',
      format: 3,
      nodes: [{ id: 'b' }],
      edges: [],
      packets: { p: {} },
      animate: {
        preset: 'scene',
        steps: [
          { ids: ['a'], actions: [{ do: 'hide', on: ['a'] }] },
          { actions: [{ do: 'show', on: ['a'] }] },
          { actions: [{ do: 'send', packet: 'p', path: ['a', 'b'] }] },
          { ids: ['b'], actions: [{ do: 'hide', on: ['a', 'b'] }, { do: 'camera', to: 'a' }] },
        ],
      },
      scenarios: [{ id: 's', steps: [{ actions: [{ do: 'show', on: ['a'] }] }] }],
      taps: [{ on: 'a', actions: [HIDE] }, { on: 'b', actions: [{ do: 'show', on: ['a'] }] }],
    };
    expect(() => checkDiagram(doc)).toThrow();
    const healed = healDoc(doc);
    expect(healed).toEqual({
      type: 'flow',
      format: 3,
      nodes: [{ id: 'b' }],
      edges: [],
      packets: { p: {} },
      animate: { preset: 'scene', steps: [{ ids: ['b'], actions: [{ do: 'hide', on: ['b'] }] }] },
      scenarios: [{ id: 's', steps: [] }],
    });
    expect(() => checkDiagram(healed)).not.toThrow();
    expect(healDoc(healed)).toBe(healed);
  });

  it('drops them in the pages of a file with format 3 in its root', () => {
    const diagram: JsonObject = { type: 'flow', nodes: [{ id: 'b' }], edges: [], animate: { steps: [{ actions: [{ do: 'show', on: ['a'] }] }] } };
    const doc: JsonObject = { type: 'pages', format: 3, pages: [{ id: 'p', name: 'P', diagram }] };
    expect(healDoc(doc)).toEqual({ type: 'pages', format: 3, pages: [{ id: 'p', name: 'P', diagram: { type: 'flow', nodes: [{ id: 'b' }], edges: [] } }] });
  });
});

describe('two people who each delete one of the last two things', () => {
  const apart = apartBy(meet);

  it('takes the section of a gantt that is left without tasks', () => {
    const task = (id: string): JsonObject => ({ id, name: id, start: '2026-01-05', end: '2026-01-06' });
    const gantt = (...tasks: string[]): JsonObject => ({ type: 'gantt', sections: [{ title: 'Uno', tasks: tasks.map(task) }, { title: 'Dos', tasks: [task('z')] }] });
    const merged = apart(gantt('a', 'b'), gantt('a'), gantt('b'));
    expect(merged).toEqual({ type: 'gantt', sections: [{ title: 'Dos', tasks: [task('z')] }] });
    expect(() => checkDiagram(merged)).not.toThrow();
  });

  it('leaves an empty page in a file without pages', () => {
    const page = (id: string): JsonObject => ({ id, name: id, diagram: { type: 'flow', nodes: [{ id: 'a' }], edges: [] } });
    const file = (...ids: string[]): JsonObject => ({ type: 'pages', pages: ids.map(page) });
    const merged = apart(file('a', 'b'), file('a'), file('b'));
    expect(merged.pages).toHaveLength(1);
    expect(() => checkDiagram(merged)).not.toThrow();
  });

  it('keeps what is then drawn in that page', () => {
    const page = (id: string): JsonObject => ({ id, name: id, diagram: { type: 'flow', nodes: [{ id: 'a' }], edges: [] } });
    const file = (...ids: string[]): JsonObject => ({ type: 'pages', pages: ids.map(page) });
    const docs = people(2, file('a', 'b'));
    docs.forEach((doc, i) => change(doc, file('a', 'b'), file(i === 0 ? 'a' : 'b')));
    meet(docs);
    const seen = agreed(docs);
    const [blank] = seen.pages as JsonObject[];
    const drawn: JsonObject = { ...seen, pages: [{ ...blank, diagram: { type: 'flow', nodes: [{ id: 'nuevo' }], edges: [] } }] };
    if (docs[0]) change(docs[0], seen, drawn);
    meet(docs);
    expect(agreed(docs)).toEqual(drawn);
  });
});

it('keeps the table of a chart that one person made read it while another one wrote its values', () => {
  const chart = (more: JsonObject): JsonObject => ({ type: 'chart', format: 3, kind: 'bar', datasets: { v: { columns: [{ name: 'a', type: 'text' }, { name: 'n', type: 'number' }], rows: [['x', 1]] } }, ...more });
  const written = (value: number): JsonObject => ({ categories: ['x'], series: [{ name: 's', values: [value] }] });
  const data = { from: 'v', by: 'a', sum: 'n' };
  const merged = apartBy(meet)(chart(written(1)), chart({ data }), chart(written(2)));
  expect(merged).toEqual(chart({ data }));
  expect(() => checkDiagram(merged)).not.toThrow();
});

describe('a new order in a list that is drawn in its order', () => {
  const merge = apartBy(meet);
  const ids = (...names: string[]): JsonObject[] => names.map((id) => ({ id, name: id }));
  const sequence = (...names: string[]): JsonObject => ({ type: 'sequence', participants: ids(...names), steps: [] });
  const gantt = (...names: string[]): JsonObject => ({ type: 'gantt', sections: [{ title: 's', tasks: ids(...names) }] });

  it.each([
    ['participants', sequence],
    ['tasks', gantt],
  ])('is kept with what someone else adds: %s', (_name, make) => {
    expect(merge(make('a', 'b', 'c'), make('b', 'c', 'a'))).toEqual(make('b', 'c', 'a'));
    expect(merge(make('a', 'b', 'c'), make('b', 'c', 'a'), make('a', 'b', 'c', 'd'))).toEqual(make('b', 'c', 'a', 'd'));
  });

  it('leaves one of each when two move the same one', () => {
    const merged = merge(sequence('a', 'b', 'c'), sequence('b', 'a', 'c'), sequence('b', 'c', 'a'));
    expect((merged.participants as JsonObject[]).map(({ id }) => id).sort()).toEqual(['a', 'b', 'c']);
  });
});

it('gives the row of an action an empty cell for the column that someone else added', () => {
  const columns = (...names: string[]): JsonObject[] => names.map((name) => ({ name, type: name === 'n' ? 'number' : 'text' }));
  const doc = (names: string[], more: JsonObject = {}): JsonObject => ({ type: 'flow', format: 3, nodes: [{ id: 'a' }], edges: [], datasets: { t: { columns: columns(...names), rows: [] } }, ...more });
  const animate = (row: Json[]): JsonObject => ({ animate: { steps: [{ actions: [{ do: 'insert', data: 't', row }] }] } });
  const merge = apartBy(meet);
  const wider = merge(doc(['id', 'n']), doc(['id', 'n', 'x']), doc(['id', 'n'], animate(['k', 3])));
  expect(wider.animate).toEqual(animate(['k', 3, null]).animate);
  const narrower = merge(doc(['id', 'n', 'x']), doc(['id', 'x']), doc(['id', 'n', 'x'], animate(['k', 3, 'z'])));
  expect((narrower.animate as JsonObject).steps).toMatchObject([{ actions: [{ row: ['k', expect.anything()] }] }]);
  for (const merged of [wider, narrower]) expect(() => checkDiagram(merged)).not.toThrow();
});

it('adds a row once when two people move the action that adds it', () => {
  const insert: JsonObject = { do: 'insert', data: 't', row: ['k'] };
  const doc = (more: JsonObject): JsonObject => file({ format: 3, datasets: { t: { columns: [{ name: 'id', type: 'text' }], rows: [] } }, ...more });
  const merged = apartBy(meet)(doc({ animate: { steps: [{ actions: [{ ...HIDE, then: [insert] }] }] } }), ...[1, 2].map(() => doc({ animate: { steps: [{ actions: [insert] }] } })));
  expect((merged.animate as JsonObject).steps).toEqual([{ actions: [insert] }]);
  expect(() => checkDiagram(merged)).not.toThrow();
});

describe('what one moves while someone else changes it keeps both', () => {
  const names = (order: string[], changed: JsonObject = {}): JsonObject[] => order.map((id) => ({ id, ...(id === 'a' ? changed : {}) }));
  const steps = (...ids: string[]): JsonObject => ({ steps: ids.map((id) => ({ ids: [id] })) });
  it.each<[string, (order: string[], changed?: JsonObject) => JsonObject, JsonObject]>([
    ['a participant', (order, changed) => ({ type: 'sequence', participants: names(order, changed), steps: [] }), { label: 'Ana' }],
    ['a task', (order, changed) => ({ type: 'gantt', sections: [{ title: 's', tasks: names(order, changed) }] }), { name: 'Ana' }],
    ['a scenario', (order, changed) => file({ format: 3, scenarios: names(order, changed).map((one) => ({ ...steps('a'), ...one })) }), { expect: 404, ...steps('a', 'b') }],
  ])('%s', (_name, make, changed) => {
    const merged = apartBy(meet)(make(['a', 'b', 'c']), make(['b', 'c', 'a']), make(['a', 'b', 'c'], changed));
    expect(merged).toEqual(make(['b', 'c', 'a'], changed));
  });

  it('leaves the field that both wrote as the one who moved it wrote it, and nothing else of the other is lost', () => {
    const make = (order: string[], changed: JsonObject = {}): JsonObject => ({ type: 'sequence', participants: names(order, changed), steps: [] });
    const merged = apartBy(meet)(make(['a', 'b']), make(['b', 'a'], { label: 'Uno' }), make(['a', 'b'], { label: 'Dos', icon: 'user' }));
    expect(merged).toEqual(make(['b', 'a'], { label: 'Uno', icon: 'user' }));
  });
});

it('takes away a trace when two people delete all of its calls', () => {
  const doc = (...ends: string[]): JsonObject => {
    const all = ends.map((pair) => ({ from: pair[0] ?? '', to: pair[1] ?? '' }));
    return { type: 'flow', format: 3, nodes: ['a', 'b', 'c'].map((id) => ({ id })), edges: all, traces: [{ title: 't', calls: all }] };
  };
  const merged = apartBy(meet)(doc('ab', 'bc'), doc('bc'), doc('ab'));
  expect(merged.traces).toBeUndefined();
  expect(() => checkDiagram(merged)).not.toThrow();
});

it.each<[string, JsonObject, string]>([
  ['task', { type: 'gantt', sections: [{ title: 's', tasks: [{ id: 'a', name: 'a' }] }] }, 'a'],
  ['node of a Sankey', { type: 'sankey', nodes: [{ id: 'a' }, { id: 'b' }], links: [{ from: 'a', to: 'b', value: 1 }] }, 'a'],
  ['link of a Sankey', { type: 'sankey', nodes: [{ id: 'a' }, { id: 'b' }], links: [{ from: 'a', to: 'b', value: 1 }] }, 'a->b'],
])('keeps the step that shows a %s by its id', (_what, diagram, id) => {
  const doc: JsonObject = { ...diagram, format: 3, animate: { steps: [{ ids: [id] }] } };
  expect(healDoc(doc)).toBe(doc);
});

describe('a page that one moves', () => {
  const page = (id: string, ...nodes: JsonObject[]): JsonObject => ({ id, name: id, diagram: { type: 'flow', nodes: [{ id: 'a' }, { id: 'b' }, ...nodes], edges: [{ from: 'a', to: 'b' }] } });
  const pages = (...list: JsonObject[]): JsonObject => ({ type: 'pages', pages: list });
  const base = pages(page('uno'), page('dos'), page('tres'));
  const merge = apartBy(meet);

  it('keeps what someone else puts in it and changes in it at the same time', () => {
    const renamed = pages(page('uno', { id: 'c' }), page('dos'), page('tres'));
    const [first] = renamed.pages as (JsonObject & { diagram: { nodes: JsonObject[] } })[];
    if (first) first.diagram.nodes[0] = { id: 'a', label: 'Otra' };
    const merged = merge(base, pages(page('dos'), page('tres'), page('uno')), renamed);
    expect(merged).toEqual(pages(page('dos'), page('tres'), first ?? {}));
  });

  it('keeps what one changes in it when two others move it', () => {
    const renamed = pages(page('uno'), page('dos'), page('tres'));
    const [first] = renamed.pages as (JsonObject & { diagram: JsonObject })[];
    if (first) first.diagram.edges = [{ from: 'a', to: 'b', label: 'Otra' }];
    const merged = merge(base, pages(page('dos'), page('uno'), page('tres')), pages(page('dos'), page('tres'), page('uno')), renamed);
    expect((merged.pages as JsonObject[]).filter(({ id }) => id !== 'dos' && id !== 'tres')).toEqual([first]);
  });

  it('stays once when two people move it', () => {
    const merged = merge(base, pages(page('dos'), page('uno'), page('tres')), pages(page('dos'), page('tres'), page('uno')));
    expect((merged.pages as JsonObject[]).map(({ id }) => id).sort()).toEqual(['dos', 'tres', 'uno']);
  });
});

describe('a document far over the limits', () => {
  const soon = (work: () => void): void => {
    const start = performance.now();
    work();
    expect(performance.now() - start).toBeLessThan(3000);
  };

  it('is not mended, and does not hold the program', () => {
    const loops = { type: 'sankey', nodes: [], links: Array.from({ length: 50_000 }, () => ({ from: 'a', to: 'a', value: 1 })) };
    soon(() => expect(healDoc(loops)).toBe(loops));
    const events = { type: 'topic', partitions: 1, events: Array.from({ length: 20_000 }, () => ({ key: 'a', label: 'b', partition: 5, offset: 0 })) };
    soon(() => void healDoc(events));
  });

  it('gives another id to each of many equal ones in little time', () => {
    const nodes = Array.from({ length: 50_000 }, (_, i) => ({ id: 'a', label: String(i) }));
    soon(() => expect(new Set((healDoc({ type: 'sankey', nodes, links: [] }).nodes as JsonObject[]).map(({ id }) => id)).size).toBe(nodes.length));
  });
});
