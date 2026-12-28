import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DIAGRAM_TYPES } from 'oak-format/engine/dsl/vocab.js';
import { describe, expect, test } from 'vitest';
import { guideAnswer, guideBookOf, guideText } from '../guide.js';
import { ROOT } from '../root.js';
import { chapterOf, guideBook, guideFor, guideSections, unlistedHeadings } from './guide-book.js';
import { COMMANDS_NOTE, FOUR_NOTE, GUIDE_TOOLS_NOTE } from './guide-note.js';

const DOCS = [
  ['oak', 'dsl', 'DSL.md'],
  ['json', 'json', 'GUIDE.md'],
] as const;
const read = (name: string): string => readFileSync(join(ROOT, 'docs', name), 'utf8');

describe.each(DOCS)('the %s reference by chapters', (format, topic, file) => {
  const source = read(file);
  const book = guideBook(format, source);
  const whole = [book.core, ...book.chapters.map(({ text }) => text)].join('');

  test('has all its headings in a chapter', () => {
    expect(unlistedHeadings(format, source)).toEqual([]);
  });

  test('loses nothing and repeats nothing', () => {
    const parts = guideSections(whole.replace(FOUR_NOTE, '').replace(COMMANDS_NOTE, '')).map(({ text }) => text);
    expect(parts.sort()).toEqual(guideSections(source).map(({ text }) => text).sort());
    expect(whole.length).toBe(source.length + GUIDE_TOOLS_NOTE.length);
  });

  test('keeps the core and each chapter short', () => {
    expect(book.core.length).toBeLessThan(14_000);
    for (const { id, text } of book.chapters) expect(text.length, id).toBeLessThan(13_000);
  });

  test('has a chapter for each type and a line of the index for each chapter', () => {
    const ids = book.chapters.map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(expect.arrayContaining([...DIAGRAM_TYPES, 'styles', 'shapes', 'motion', 'reuse', 'pages', 'commands']));
    expect(book.index.split('\n').map((line) => line.slice(2, line.indexOf(':')))).toEqual(ids);
  });

  test('gives a diagram what it uses and no more', () => {
    const text = guideFor(book, { type: 'flow', usesStyles: true });
    expect(text.startsWith(book.core)).toBe(true);
    expect(text).toContain(chapterOf(book, 'flow')?.text);
    expect(text).toContain(chapterOf(book, 'styles')?.text);
    expect(text).not.toContain(chapterOf(book, 'gantt')?.text);
    expect(text).not.toContain(chapterOf(book, 'motion')?.text);
    expect(text).not.toContain('## Tipos de diagrama');
  });

  test('gives every part of the data, the motion and the pages', () => {
    const text = guideFor(book, { type: 'architecture', usesMotion: true, usesData: true, usesFour: true, usesPages: true });
    for (const { id, text: chapter } of book.chapters) {
      if (/^(motion|pages|data|reuse)/.test(id)) expect(text, id).toContain(chapter);
    }
  });

  test('offers the types when the diagram has none', () => {
    for (const type of [undefined, 'nothing']) {
      const text = guideFor(book, type ? { type } : {});
      expect(text).toContain('## Tipos de diagrama');
      expect(text).toContain('- gantt: ');
      expect(text).not.toContain('- styles: ');
    }
  });

  test('is what the tool answers', () => {
    expect(guideBookOf(topic)).toBe(guideBookOf(topic));
    const start = guideAnswer(topic);
    expect(start).toContain(book.core);
    expect(start).toContain(book.index);
    expect(start).toContain('chapter: "all"');
    expect(guideAnswer(topic, 'all')).toBe(guideText(topic));
    expect(guideAnswer(topic, 'gantt')).toBe(chapterOf(book, 'gantt')?.text);
    expect(guideAnswer(topic, 'core')).toBe(book.core);
  });

  test('says which chapter is alike', () => {
    expect(guideAnswer(topic, 'stile')).toContain('styles');
    expect(guideAnswer(topic, 'stile')).toContain('No hay un capítulo «stile»');
  });
});

describe('a new heading', () => {
  test('is told, and its text stays with the part before it', () => {
    const source = '# Lenguaje `.oak` — referencia\n## gantt\nuno\n## Algo nuevo\n```\n# no es título\n```\n';
    expect(unlistedHeadings('oak', source)).toEqual(['Algo nuevo']);
    expect(chapterOf(guideBook('oak', source), 'gantt')?.text).toContain('# no es título');
  });

  test('is found with the line ends of Windows too', () => {
    expect(unlistedHeadings('oak', '## gantt\r\nx\r\n')).toEqual([]);
  });
});

test('the data of the long .oak part is cut again', () => {
  const ids = guideBookOf('dsl').chapters.map(({ id }) => id);
  expect(ids).toEqual(expect.arrayContaining(['data-tables', 'data-messages', 'data-actions', 'data-cases']));
  expect(guideAnswer('dsl', 'data')).toContain('data-tables');
});
