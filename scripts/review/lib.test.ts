import { describe, expect, it } from 'vitest';
import type { Json } from 'oak-format/engine/model/model.js';
import { checkDiagram } from 'oak-format/engine/read-diagram.js';
import { DOCUMENT_TYPES, documentOf, formatsOf, oddText, partOf, plainText, randomOf, shrink, smallerThan } from './lib.js';

const numbers = (seed: number, name?: string): number[] => {
  const random = randomOf(seed, name);
  return Array.from({ length: 5 }, () => random.below(1000));
};

describe('randomOf', () => {
  it('gives the same numbers for the same seed and name', () => {
    expect(numbers(7, 'a')).toEqual(numbers(7, 'a'));
    expect(numbers(7, 'a')).not.toEqual(numbers(8, 'a'));
    expect(numbers(7, 'a:1')).not.toEqual(numbers(7, 'a:2'));
  });

  it('forks without moving the numbers of the first', () => {
    const random = randomOf(3);
    random.fork('x').below(10);
    expect(random.below(1000)).toBe(randomOf(3).below(1000));
  });

  it('stays between the limits', () => {
    const random = randomOf(1);
    const seen = new Set(Array.from({ length: 300 }, () => random.between(2, 5)));
    expect([...seen].sort()).toEqual([2, 3, 4, 5]);
  });
});

describe('documentOf', () => {
  const kinds = DOCUMENT_TYPES.flatMap((type) => formatsOf(type).map((format) => ({ type, format })));

  it.each(kinds)('$type of format $format is right', ({ type, format }) => {
    for (let i = 0; i < 60; i++) {
      const doc = documentOf(randomOf(i, `${type}${format}`), { type, format, text: i % 3 === 0 ? oddText : undefined });
      expect(() => checkDiagram(doc), JSON.stringify(doc)).not.toThrow();
      expect([doc.type, doc.format ?? 1]).toEqual([type, format]);
    }
  });

  it('is the same for the same seed', () => {
    expect(documentOf(randomOf(5))).toEqual(documentOf(randomOf(5)));
  });

  it('has hostile names and what came with format 3, or only usual names', () => {
    const all = (hostileNames: boolean): string => JSON.stringify(Array.from({ length: 200 }, (_, i) => documentOf(randomOf(i), { type: 'architecture', format: 3, hostileNames, ...(hostileNames ? {} : { text: plainText }) })));
    for (const word of ['"__proto__"', '</style>', 'endpoints', 'meter', 'scenarios', 'taps', 'traces', 'latencyMs', '"do":"camera"', '"do":"select"', '"private":true']) expect(all(true)).toContain(word);
    expect(all(false)).not.toMatch(/__proto__|<\/style>|toString/);
  });

  it('has what came with format 4', () => {
    const all = JSON.stringify(Array.from({ length: 200 }, (_, i) => documentOf(randomOf(i), { type: 'architecture', format: 4 })));
    for (const word of ['"as":', '"values":', '"templates":', '"transitions":', '"effects":', '"packages":', '"do":"run"', '"with":"marca.', '"blur":', '"glow":', '"ripple":', '"shine":', '"burstFigure":']) expect(all).toContain(word);
  });

  it('refuses a format that cannot say the type', () => {
    expect(() => documentOf(randomOf(1), { type: 'topic', format: 2 })).toThrow('topic');
  });
});

describe('shrink', () => {
  it('keeps only what fails, in lists, objects and texts', async () => {
    const input: Json = { type: 'flow', nodes: [{ id: 'a', label: 'uno' }, { id: 'b', label: 'x <b> y' }, { id: 'c' }], edges: [] };
    expect(await shrink(input, (next) => JSON.stringify(next).includes('<b>'))).toEqual({ nodes: [{ label: '<b>' }] });
  });

  it('keeps names like __proto__', async () => {
    const input = JSON.parse('{"a":{"__proto__":1,"b":2}}') as Json;
    expect(JSON.stringify(await shrink(input, (next) => JSON.stringify(next).includes('__proto__')))).toBe('{"a":{"__proto__":0}}');
  });

  it('takes lines out of a text first', async () => {
    expect(await shrink('a\nb\nmalo aquí\nc', (text) => text.includes('malo'))).toBe('malo');
  });

  it('stops at its limit and never gives an input that is right', async () => {
    const input = Array.from({ length: 50 }, (_, i) => i);
    const small = await shrink(input, (next) => next.length >= 10, { tries: 3, ms: 1000 });
    expect(small.length).toBeGreaterThanOrEqual(10);
  });

  it('has nothing smaller than an empty value', () => {
    for (const value of ['', 0, null, true, [], {}]) expect([...smallerThan(value)]).toEqual([]);
  });
});

describe('partOf', () => {
  it('shows where two texts part', () => {
    expect(partOf('abcdef', 'abXdef', 2)).toEqual({ expected: '"abcd" at 2 of 6', got: '"abXd" at 2 of 6' });
  });
});
