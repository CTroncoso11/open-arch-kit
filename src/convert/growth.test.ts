import { afterEach, describe, expect, it } from 'vitest';
import { limitImports } from './growth.js';
import { detectFormat, importDiagram, type ImportFormat } from './index.js';

const rows = (count: number, row: (i: number) => string, between = '\n'): string => Array.from({ length: count }, (_, i) => row(i)).join(between);
const SIZE = 100_000;
const many = (part: string): string => part.repeat(Math.floor(SIZE / part.length));

/** Each of these took from several seconds to hours when a part of the text was tried from every letter of it. */
const LONG: Record<string, [ImportFormat, string]> = {
  'a sequence line with blanks': ['mermaid', `sequenceDiagram\nA${many(' ')}x`],
  'a sequence message with blanks before its arrow': ['mermaid', `sequenceDiagram\nA${many(' ')}x${many(' ')}->>B: hola`],
  'a sequence note with blanks': ['mermaid', `sequenceDiagram\nNote over A${many(' ')}B${many(' ')}`],
  'a participant with a long name': ['mermaid', `sequenceDiagram\nparticipant A${many('--')}x`],
  'a participant with many data': ['mermaid', `sequenceDiagram\nparticipant A@{${many('@{} ')}x`],
  'flowchart data that do not close': ['mermaid', `flowchart TD\na@{${many('--')}x`],
  'a class with blanks': ['mermaid', `classDiagram\nclass A${many(' ')}x`],
  'a table with blanks': ['mermaid', `erDiagram\na[${many(' ')}x`],
  'a column with blanks': ['mermaid', `erDiagram\na {\nint b ${many(' ')}x`],
  'a state with a long name': ['mermaid', `stateDiagram-v2\nA${many('_')}x`],
  'a chart axis with blanks': ['mermaid', `xychart-beta\nx-axis a${many(' ')}x`],
  'a chart axis with a long number': ['mermaid', `xychart-beta\nx-axis a${many('1.')}x`],
  'a slice with blanks': ['mermaid', `pie\na${many(' ')}x`],
  'a service with blanks': ['mermaid', `architecture-beta\nservice a${many(' ')}x`],
  'a gantt with a date of many hours': ['mermaid', `gantt\ndateFormat ${'H'.repeat(80)}\na : b, ${'1'.repeat(60)}x, 1d`],
  'a letter with many marks': ['d2', `a${many('\u0301\u0323')}`],
  'a D2 name with many levels': ['d2', `${many('a.')}b -> c`],
  'a D2 name with many low lines': ['d2', `a${many('_')}x`],
};

/** Each of these is a short text that asks for thousands of times its own size. */
const WIDE: Record<string, [ImportFormat, string]> = {
  'lines from many boxes to many boxes': ['mermaid', `flowchart TD\n${rows(3000, (i) => `a${i}`, ' & ')} --> ${rows(3000, (i) => `b${i}`, ' & ')}`],
  'many classes for many boxes': ['mermaid', `flowchart TD\na-->b\nclass ${rows(10_000, (i) => `a${i}`, ',')} ${rows(10_000, (i) => `x${i}`, ',')}`],
  'a long label in many lines': ['mermaid', `flowchart TD\n${rows(70, (i) => `a${i}`, ' & ')} -->|${'x'.repeat(100_000)}| ${rows(70, (i) => `b${i}`, ' & ')}`],
  'junctions one after another': ['mermaid', `architecture-beta\n${rows(8, (i) => `junction j${i}`)}\n${rows(8, (i) => rows(12, () => `${i === 0 ? 'a' : `j${i - 1}`}:R --> L:j${i}`))}\n${rows(12, () => 'j7:R --> L:b')}`],
  'states one inside another': ['mermaid', `stateDiagram-v2\n${rows(3000, (i) => `state a${i} {`)}\nx`],
  'D2 classes made of classes': ['d2', `classes: {\n${rows(40, (i) => `k${i}: {class: [k${i + 1};k${i + 1}]}`)}\nk40: {shape: queue}\n}\na.class: k0`],
  'a long D2 name with many inside': ['d2', rows(2, (p) => `${'x'.repeat(50_000)}${p}: {\n${rows(15_000, (i) => `a${i}`)}\n}`)],
  'Structurizr constants made of constants': ['structurizr', `workspace {\n!const a0 "xxxxxxxxxx"\n${rows(40, (i) => `!const a${i + 1} "\${a${i}}\${a${i}}"`)}\nmodel {\na = person "\${a40}"\n}\n}`],
  'a long Structurizr constant in many places': ['structurizr', `workspace {\n!const a "${'x'.repeat(50_000)}"\nmodel {\n${rows(10_000, () => 'person "${a}"')}\n}\n}`],
  'many Structurizr tags in many boxes': ['structurizr', `workspace {\nmodel {\narchetypes {\nk = container {\ntags "${rows(20_000, (i) => `t${i}`, ',')}"\n}\n}\n${rows(8000, (i) => `k "n${i}"`)}\n}\n}`],
};

function timeOf(work: () => unknown): number {
  const start = performance.now();
  try {
    work();
  } catch {
    // To refuse it is an answer too, if it is a quick one.
  }
  return performance.now() - start;
}

const flowOf = (count: number): string => `flowchart TD\n${rows(count, (i) => `n${i}["Paso ${i}"] --> n${i + 1}`)}`;
const itemsOf = (data: unknown): Record<string, unknown[]> => data as Record<string, unknown[]>;

describe('a long text', () => {
  it.each(Object.entries(LONG))('is read in the time of its size: %s', (_name, [format, text]) => {
    expect(timeOf(() => importDiagram(text, format))).toBeLessThan(2000);
    expect(timeOf(() => detectFormat(text))).toBeLessThan(2000);
  });

  it('is recognized in the time of its size, though it is of no language', () => {
    for (const text of ['|', 'a--', '%%{', '---\n', ' '].flatMap((part) => [`${many(part)}!`, `a -> ${many(part)}!`, `a: |md\n${many(part)}x`]).concat(`${'a--'.repeat(40)}!`)) expect(timeOf(() => detectFormat(text))).toBeLessThan(1000);
  });
});

describe('a short text that multiplies', () => {
  it.each(Object.entries(WIDE))('is refused before it takes the memory: %s', (_name, [format, text]) => {
    const before = process.memoryUsage().heapUsed;
    const start = performance.now();
    expect(() => importDiagram(text, format)).toThrow(/divídelo|acorta ese|usa menos|reduce el/i);
    expect(performance.now() - start).toBeLessThan(3000);
    expect((process.memoryUsage().heapUsed - before) / 2 ** 20).toBeLessThan(200);
  });
});

describe('the pieces of an import', () => {
  afterEach(() => limitImports(Infinity));

  it('are many more in the computer of a person than in the server', () => {
    const { nodes, edges } = itemsOf(importDiagram(flowOf(20_000), 'mermaid').data);
    expect([nodes?.length, edges?.length]).toEqual([20_001, 20_000]);
    limitImports(5000);
    expect(() => importDiagram(flowOf(20_000), 'mermaid')).toThrow(/más de 5000 piezas/);
    expect(itemsOf(importDiagram(flowOf(2000), 'mermaid').data).nodes).toHaveLength(2001);
  });

  it('count the lines of `a & b --> c & d` before they are made', () => {
    limitImports(100);
    const cross = (count: number): string => `flowchart TD\n${rows(count, (i) => `a${i}`, ' & ')} --> ${rows(count, (i) => `b${i}`, ' & ')}`;
    expect(itemsOf(importDiagram(cross(8), 'mermaid').data).edges).toHaveLength(64);
    expect(() => importDiagram(cross(11), 'mermaid')).toThrow(/más de 100 piezas/);
  });
});

describe('a message of a sequence', () => {
  const stepsOf = (line: string): unknown[] => itemsOf(importDiagram(`sequenceDiagram\n${line}`, 'mermaid').data).steps ?? [];

  it.each([
    ['A->>B: hola: mundo', { from: 'A', to: 'B', label: 'hola: mundo' }],
    ['A ->>+ B : hola', { from: 'A', to: 'B', label: 'hola', activate: true }],
    ['A-->>-B: listo', { from: 'A', to: 'B', kind: 'reply', label: 'listo', deactivate: true }],
    ['web-app->>B: x -> y', { from: 'web-app', to: 'B', label: 'x -> y' }],
    ['A-)B: aviso', { from: 'A', to: 'B', kind: 'async', label: 'aviso' }],
    ['A->>B', { from: 'A', to: 'B' }],
  ])('is cut at its first arrow: %s', (line, step) => {
    expect(stepsOf(line)).toEqual([step]);
  });

  it('needs somebody who receives it', () => {
    const { data, losses } = importDiagram('sequenceDiagram\nA->>B: hola\nA->>', 'mermaid');
    expect(itemsOf(data).participants).toHaveLength(2);
    expect(losses.join(' ')).toContain('A->>');
  });
});
