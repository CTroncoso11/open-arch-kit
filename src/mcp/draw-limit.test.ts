import { afterEach, beforeEach, expect, it } from 'vitest';
import { parseOak } from 'oak-format/engine/dsl/index.js';
import { assertDrawable, limitDrawings } from './draw-limit.js';

const LONG = 'palabra '.repeat(500);
const boxes = (count: number, line: (i: number) => string): string => Array.from({ length: count }, (_, i) => line(i)).join('\n');
const read = (text: string): unknown => {
  const { data, errors } = parseOak(text);
  expect(errors).toEqual([]);
  return data;
};

beforeEach(() => limitDrawings(5000));
afterEach(() => limitDrawings(Infinity));

it.each([
  ['a long value in many boxes', `flow format 4\nvalue v "${LONG}"\n${boxes(200, (i) => `a${i} "{{v}} {{v}}"`)}`],
  ['a long template in many boxes', `flow format 4\ntemplate t [label: "${LONG}"]\n${boxes(200, (i) => `a${i} [as: t]`)}`],
])('refuses %s', (_what, text) => {
  expect(() => assertDrawable(read(text))).toThrow(/constantes y las plantillas/);
});

it('lets a big diagram use its values and templates in every box', () => {
  const text = `flow format 4\nvalue v "2.1"\ntemplate t [tech: nestjs, radius: 12]\n${boxes(1500, (i) => `a${i} "Paso ${i} {{v}}" [as: t]`)}`;
  expect(() => assertDrawable(read(text))).not.toThrow();
});

it('says nothing about the length of a text that is written once', () => {
  expect(() => assertDrawable({ type: 'flow', nodes: boxes(200, () => LONG).split('\n').map((label, i) => ({ id: `n${i}`, label })), edges: [] })).not.toThrow();
});

it('counts what a page takes from its file', () => {
  const page = { type: 'flow', nodes: Array.from({ length: 200 }, (_, i) => ({ id: `n${i}`, label: '{{v}}' })), edges: [] };
  expect(() => assertDrawable(page)).not.toThrow();
  expect(() => assertDrawable(page, { type: 'pages', format: 4, values: { v: LONG } })).toThrow(/constantes y las plantillas/);
});
