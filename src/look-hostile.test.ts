import { NESTING_MAX } from 'oak-format/engine/model/limits.js';
import { ZodError } from 'zod';
import { describe, expect, it } from 'vitest';
import { parseOak, toOak } from 'oak-format/engine/dsl/index.js';
import { dslTexts } from 'oak-format/engine/i18n/dsl.js';
import { applyMotion } from 'oak-format/engine/motion/index.js';
import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import { newKeysOf } from 'oak-format/engine/model/look/pieces.js';
import { selectorKeys } from 'oak-format/engine/model/look/table.js';
import { diagramPageHtml } from 'oak-format/engine/page.js';
import { canRead, checkDiagram, readDiagram, readPages } from 'oak-format/engine/read-diagram.js';
import { renderDiagram } from 'oak-format/engine/render/index.js';
import { loadSource } from './source.js';
import { standaloneSvg } from 'oak-format/engine/standalone-svg.js';
import { expectQuick } from 'oak-format/engine/test-utils/hostile.js';

const MARK = 'x9y';
const HOSTILE = [`"${MARK}`, `'${MARK}`, `</style><script>${MARK}</script>`, `url(http://e.test/${MARK})`, `;${MARK}`, `}${MARK}{`, `red" onload="${MARK}`, `#ffffff;${MARK}`, `\n${MARK}`];

const flow = (more: JsonObject, node: JsonObject = {}, edge: JsonObject = {}, shape: JsonObject = {}): JsonObject => ({
  type: 'flow',
  format: 5,
  nodes: [{ id: 'a', ...node }, { id: 'b' }],
  edges: [{ from: 'a', to: 'b', ...edge }],
  shapes: [{ id: 's', kind: 'rect', x: 0, y: 0, width: 50, height: 30, ...shape }],
  ...more,
});

/** One diagram for each place that takes a name, a colour or a property. */
const places = (bad: string): JsonObject[] => {
  const styled = ['node', 'edge', 'shape', '.x'].flatMap((selector) =>
    selectorKeys(selector, 'flow').map((key) => flow({ styles: { [selector]: { order: 1, [key]: bad } } }, { class: 'x' }, { class: 'x' }, { class: 'x' })),
  );
  return [
    ...styled,
    ...selectorKeys('node', 'flow').map((key) => flow({}, { [key]: bad })),
    ...selectorKeys('edge', 'flow').map((key) => flow({}, {}, { [key]: bad })),
    ...selectorKeys('shape', 'flow').map((key) => flow({}, {}, {}, { [key]: bad })),
    flow({}, { class: bad }),
    flow({}, { class: ['x', bad] }),
    flow({ colors: { [bad]: '#112233' } }, { fill: bad }, { color: bad }),
    flow({ colors: { marca: bad } }, { fill: 'marca' }, { color: 'marca' }),
    flow({ styles: { [bad]: { order: 1, fill: 'red' } } }),
    flow({ styles: { [`.${bad}`]: { order: 1, fill: 'red' } } }, { class: bad }),
    flow({ styles: { '.x': { order: 1, [bad]: 'red' } } }, { class: 'x' }),
    flow({ styles: { '.x': { order: bad } } }, { class: 'x' }),
    flow({ format: bad }),
  ];
};

const lines = (bad: string): string[] => {
  const text = JSON.stringify(bad);
  return [
    `color marca ${text}`,
    `color ${bad} "#112233"`,
    `style .${bad} [fill: red]`,
    `style .x [fill: ${text}]`,
    `style .x [fill: ${bad}]`,
    `style .x [${bad}: red]`,
    `style edge [weight: ${text}]`,
    `a [class: ${text}]`,
    `a [fill: ${text}]`,
    `a -> b [color: ${text}]`,
  ];
};

/** What the files of a drawing hold; nothing when it cannot be drawn. */
async function filesOf(data: unknown): Promise<string> {
  let spec;
  try {
    ({ spec } = readDiagram(data));
  } catch {
    return '';
  }
  const drawn = await renderDiagram(spec);
  return [standaloneSvg(drawn.svg, {}), standaloneSvg(applyMotion(drawn.svg, { hover: true }), { animated: true }), diagramPageHtml(spec, drawn)].join('\n');
}

it('draws the same diagram when nothing in it is hostile', async () => {
  const data = flow({ colors: { marca: '#112233' }, styles: { '.x': { order: 1, fill: 'marca' } } }, { class: 'x' });
  expect(() => checkDiagram(data)).not.toThrow();
  expect(await filesOf(data)).toContain('#112233');
});

describe.each(HOSTILE)('a name, a colour or a property that holds %j', (bad) => {
  it('is an error in the data, and never gets into a drawing', async () => {
    for (const data of places(bad)) {
      expect(() => checkDiagram(data), JSON.stringify(data)).toThrow();
      expect(await filesOf(data), JSON.stringify(data)).not.toContain(MARK);
    }
  });

  it('is nothing for a file of an older format, as any other unknown field', async () => {
    for (const key of newKeysOf('node')) expect(await filesOf(flow({ format: 2 }, { [key]: bad })), key).not.toContain(MARK);
  });

  it('is an error in the text, and never gets into a drawing', async () => {
    for (const line of lines(bad)) {
      const { data, errors } = loadSource(`flow right format 2\n${line}\nb\n`, 'oak');
      if (errors.length === 0) expect(() => checkDiagram(data), line).toThrow();
      if (errors.length === 0) expect(await filesOf(data), line).not.toContain(MARK);
    }
  });
});

/** Names that every object already has. */
const PROTOTYPE_NAMES = ['__proto__', 'constructor', 'toString', 'valueOf', 'hasOwnProperty'];

describe.each(PROTOTYPE_NAMES)('the name %s, which every object has', (name) => {
  const linesOf = (text: string): number[] => loadSource(text, 'oak').errors.map((e) => e.line);

  it('is an unknown field on its line, never a silent one', () => {
    expect(linesOf(`flow format 2\na [${name}: x]\n`)).toEqual([2]);
    expect(linesOf(`flow format 2\nstyle .x [${name}: red]\na\n`)).toEqual([2]);
  });

  it('keeps its value as a normal field', () => {
    for (const line of [`a [${name}: {status: risk}]`, `a [data: {${name}: {status: risk}}]`]) {
      const { data } = parseOak(`flow\n${line}\n`);
      expect(parseOak(toOak(data)).data, line).toEqual(data);
      expect(JSON.stringify(data), line).toContain(name);
    }
    const { data } = parseOak(`flow\nset ${name}: {title: hey}\na\n`);
    expect(isObject(data) && Object.getPrototypeOf(data)).toBe(Object.prototype);
    expect(isObject(data) && Object.hasOwn(data, name)).toBe(true);
  });

  it('is a good id, with its place', () => {
    const { data, errors } = parseOak(`flow\n${name} @ 10,20\nb\n${name} -> b\n`);
    expect(errors).toEqual([]);
    expect(isObject(data) && isObject(data.positions) && Object.entries(data.positions)).toEqual([[name, { x: 10, y: 20 }]]);
    expect(parseOak(toOak(data)).data).toEqual(data);
  });

  it('is not an action of a git graph', () => {
    expect(linesOf(`gitgraph\ncommit "a"\n${name} x\n`)).toEqual([3]);
    expect(toOak({ type: 'gitgraph', actions: [{ do: name }] })).toContain(`do ${name}`);
  });

  it('is not a kind of message in a sequence', () => {
    const data = { type: 'sequence', participants: [{ id: 'a' }], steps: [{ from: 'a', to: 'a', kind: name }] };
    expect(toOak(data)).toContain(`a -> a [kind: ${name}]`);
  });

  it('keeps the baseline of a task', () => {
    const { data } = parseOak(`gantt\nbaseline ${name} [start: 2026-01-01, end: 2026-01-02]\n`);
    expect(isObject(data) && isObject(data.baseline) && Object.keys(data.baseline)).toEqual([name]);
  });
});

describe('sizes that nobody writes by hand', () => {
  const manyStyles = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`.estilo-con-un-nombre-largo-${i}`, { order: i + 1, fill: 'red' }]));

  it.each([
    ['20,000 names that do not exist', Array.from({ length: 20_000 }, (_, i) => `estilo-con-un-nombre-lergo-${i}x`)],
    ['one name of a million letters', 'x'.repeat(1_000_000)],
  ])('looks for %s without a freeze', async (_name, names) => {
    await expectQuick(() => expect(() => checkDiagram(flow({ styles: manyStyles }, { class: names }))).toThrow(ZodError));
  });

  it('reads 20,000 style lines without a freeze', async () => {
    const text = Array.from({ length: 20_000 }, (_, i) => `style .s${i} [fill: red]`).join('\n');
    await expectQuick(() => parseOak(`flow format 2\n${text}\na\n`));
  });

  const nestedLines = Array.from({ length: 3000 }, (_, i) => `${' '.repeat(i + 1)}zone z${i}`).join('\n');
  it.each([
    ['lines', `architecture\nzone z\n${nestedLines}\n`, NESTING_MAX + 3],
    ['lists', `flow format 2\na [fill: ${'['.repeat(5000)}${']'.repeat(5000)}]\n`, 2],
    ['objects in a set line', `flow\nset x: ${'{a: '.repeat(5000)}1${'}'.repeat(5000)}\na\n`, 2],
  ])('says on its line that %s nest too much', (_name, text, line) => {
    expect(parseOak(text).errors).toEqual([expect.objectContaining({ line, message: dslTexts().source.tooDeep(NESTING_MAX) })]);
  });

  it('refuses data that nests too much with a normal error', () => {
    let zone: JsonObject = { id: 'z' };
    for (let i = 0; i < 3000; i++) zone = { id: `z${i}`, children: [zone] };
    const state: JsonObject = { type: 'state', states: [zone] };
    const inPages: JsonObject = { type: 'pages', format: 2, pages: [{ id: 'p', name: 'P', diagram: state }] };
    for (const data of [state, inPages]) {
      expect(canRead(data)).toBe(false);
      expect(() => checkDiagram(data)).toThrow(ZodError);
    }
    expect(() => readDiagram(state)).toThrow(ZodError);
    expect(() => readPages(inPages)).toThrow(ZodError);
  });
});

describe('numbers that do not fit', () => {
  it.each(['1e999', '-1e999'])('%s is never a number', (n) => {
    expect(loadSource(`flow\na @ ${n},3\n`, 'oak').errors.map((e) => e.line)).toEqual([2]);
    for (const text of [`chart bar\nlabels A\nseries S: ${n}\n`, `flow\na [x: ${n}]\n`, `flow\nset x: ${n}\na\n`]) {
      const { data } = parseOak(text);
      expect(JSON.stringify(data), text).toContain(n);
      expect(parseOak(toOak(data)).data, text).toEqual(data);
    }
  });
});

describe('arrows where a word goes', () => {
  it.each(['->', '--', '<->'])('keeps the category %s of a chart', (word) => {
    const data = { type: 'chart', kind: 'bar', categories: [word, 'South'], series: [{ name: 'S', values: [1, 2] }] };
    expect(parseOak(toOak(data))).toMatchObject({ data, errors: [] });
  });

  it.each(['->', '<->', '-->'])('reads `animate %s b` as a connection', (arrow) => {
    const { data } = parseOak(`flow\nanimate ${arrow} b\n`);
    expect(data).toMatchObject({ edges: [{ from: 'animate', to: 'b' }] });
    expect(data).not.toHaveProperty('animate');
  });
});

/** Always the same numbers, so that a failure can be repeated. */
function randomFrom(seed: number): (max: number) => number {
  let state = seed;
  return (max) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * max);
  };
}

describe('texts made of random pieces', () => {
  const PIECES = [
    'a', 'b', 'node', 'edge', 'style', 'color', 'class', 'fill', 'format', '2', '2.5', '1e999', '-0', 'NaN', '__proto__', 'constructor', 'animate', 'set', 'zone', 'x', '.x', 'marca', 'red',
    '"#c33c00"', '"', '""', '\\', '[', ']', '{', '}', ',', ':', '@', '->', '--', '<->', '||--o{', '#', '\n', '\n', '\n  ', ' ', ' ', ' ', '\u200b', '\u202e', '\0', 'É', '\u{1f600}',
  ];
  const HEADS = ['flow format 2', 'architecture right format 2', 'state', 'er format 2', 'class format 2', 'sequence', 'gantt', 'mindmap', 'gitgraph', 'chart bar', 'wireframe', 'pages [format: 2]'];

  it('are read, or refused with an error in its place, and are the same after writing them', () => {
    const random = randomFrom(20261224);
    const pick = (list: readonly string[]): string => list[random(list.length)] ?? '';
    for (let n = 0; n < 4000; n++) {
      const text = `${pick(HEADS)}\n${Array.from({ length: 1 + random(30) }, () => pick(PIECES) + pick(['', ' '])).join('')}`;
      const { data, errors } = parseOak(text);
      const lastLine = text.split('\n').length;
      for (const { line, message } of errors) {
        expect(line >= 1 && line <= lastLine, text).toBe(true);
        expect(message, text).not.toContain(dslTexts().index.internalError(''));
      }
      if (errors.length > 0) continue;
      expect(parseOak(toOak(data)), text).toMatchObject({ data, errors: [] });
      try {
        checkDiagram(data);
      } catch (err) {
        expect(err, text).toBeInstanceOf(ZodError);
      }
    }
  });
});
