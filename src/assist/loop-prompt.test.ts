import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LOCAL_ICONS } from 'oak-format/engine/local-icons.js';
import { DRAW_LANGS } from 'oak-format/engine/model/kinds.js';
import { guideText } from '../guide.js';
import { speakIn } from '../i18n/request-lang.js';
import { depsOf, inputOf, scripted, turnText } from '../test-utils/assist-chat.js';
import { EXAMPLES } from '../test-utils/examples.js';
import { WorkingCopy } from './copy.js';
import { guideBook, type GuideBook } from './guide-book.js';
import { loopSystem, openingTurns, WHOLE_FILE_LETTERS } from './loop-prompt.js';
import { toolSpecs } from './tools.js';

/** What went in every request before the assistant worked by steps. */
const LETTERS_BEFORE = 132_000;
const SYSTEM_MAX = 26_000;

const BOOKS: readonly GuideBook[] = [guideBook('oak', guideText('dsl')), guideBook('json', guideText('json'))];
const [, SMALL = ''] = EXAMPLES.find(([name]) => name === 'how-it-works.oak') ?? [];

const opening = (text: string, limit?: number): string => {
  const input = inputOf({ text, prompt: 'Agrega un caché' });
  return openingTurns(input, new WorkingCopy(input, depsOf(scripted().chat)), limit === undefined ? {} : { limit }).map(turnText).join('\n');
};

describe('what each request carries', () => {
  it.each(BOOKS)('the system of $format is short, and the lists of names are for find', (book) => {
    const system = loopSystem(book);
    expect(system.length).toBeLessThan(SYSTEM_MAX);
    expect(system).toContain(book.core);
    for (const { id } of book.chapters) expect(system).toContain(`- ${id}: `);
    expect(system).toContain('- align: ');
    const words = new Set(system.split(/[\s,]+/));
    expect(LOCAL_ICONS.filter((name) => words.has(name)).length).toBeLessThan(LOCAL_ICONS.length / 3);
  });

  it('a small diagram takes a fifth of what it took', () => {
    const text = readFileSync(SMALL, 'utf8');
    const [book] = BOOKS;
    const system = book ? loopSystem(book).length : Infinity;
    const first = opening(text).length;
    const tools = JSON.stringify(toolSpecs(true)).length;
    console.info(`letters of the first request: system ${system} + message ${first} (file ${text.length}) + tools ${tools}; before, ${LETTERS_BEFORE}`);
    expect(system + first + tools).toBeLessThan(LETTERS_BEFORE / 5);
  });

  it.each(DRAW_LANGS)('is always the same in %s, so the services keep it', (lang) => {
    for (const book of BOOKS) expect(speakIn(lang, () => loopSystem(book))).toBe(speakIn(lang, () => loopSystem(book)));
  });

  it('a file goes whole until the limit, and above it as an outline', () => {
    const text = `flow right\n${Array.from({ length: 3000 }, (_, i) => `n${i} "Paso ${i}"`).join('\n')}\n`;
    expect(text.length).toBeGreaterThan(WHOLE_FILE_LETTERS);
    expect(opening(text)).toContain('this is its outline');
    expect(opening(text).length).toBeLessThan(WHOLE_FILE_LETTERS);
    expect(opening(text, Infinity)).toContain(text);
    expect(opening('')).toContain('The file is empty.');
  });

  it('with an outline goes how the elements of the request are written', () => {
    const text = `flow right\n${Array.from({ length: 3000 }, (_, i) => `n${i} "Paso ${i}" [fill: green]`).join('\n')}\n`;
    const input = inputOf({ text, prompt: 'Renombra Paso 2917 a Cobros', selection: ['n5'] });
    const said = openingTurns(input, new WorkingCopy(input, depsOf(scripted().chat))).map(turnText).join('\n');
    expect(said).toContain('| n2917 "Paso 2917" [fill: green]');
    expect(said).toContain('| n5 "Paso 5" [fill: green]');
    expect(said).not.toContain('| n291 ');
  });
});
