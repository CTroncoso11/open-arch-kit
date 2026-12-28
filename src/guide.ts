import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { suggest } from 'oak-format/engine/suggest.js';
import { chapterOf, guideBook, type GuideBook } from './assist/guide-book.js';
import { GUIDE_TOOLS_NOTE } from './assist/guide-note.js';
import { ROOT } from './root.js';

export type GuideTopic = 'json' | 'dsl';

const sources = new Map<GuideTopic, string>();
const books = new Map<GuideTopic, GuideBook>();

function docOf(topic: GuideTopic): string {
  let text = sources.get(topic);
  if (text === undefined) {
    text = readFileSync(join(ROOT, 'docs', topic === 'dsl' ? 'DSL.md' : 'GUIDE.md'), 'utf8');
    sources.set(topic, text);
  }
  return text;
}

/** The whole reference: docs/GUIDE.md (JSON specs) or docs/DSL.md (.oak language). */
export function guideText(topic: GuideTopic = 'json'): string {
  return docOf(topic) + GUIDE_TOOLS_NOTE;
}

export function guideBookOf(topic: GuideTopic = 'json'): GuideBook {
  let book = books.get(topic);
  if (!book) {
    book = guideBook(topic === 'dsl' ? 'oak' : 'json', docOf(topic));
    books.set(topic, book);
  }
  return book;
}

const HOW_TO_ASK = 'Pide un capítulo con `guide` y `chapter: "<id>"`; `chapter: "all"` da la guía entera.';

/** What the MCP tool `guide` answers: the core and the index, one chapter, or everything with `all`. */
export function guideAnswer(topic: GuideTopic = 'json', chapter?: string): string {
  if (chapter === 'all') return guideText(topic);
  const book = guideBookOf(topic);
  if (chapter === undefined) return `${book.core}\n## Capítulos\n${book.index}\n\n${HOW_TO_ASK}\n`;
  if (chapter === 'core') return book.core;
  const found = chapterOf(book, chapter);
  if (found) return found.text;
  const ids = book.chapters.map(({ id }) => id);
  const family = ids.filter((id) => chapter.length > 2 && (id.includes(chapter) || chapter.includes(id)));
  const alike = family.length > 0 ? ` Parecidos: ${family.join(', ')}.` : ` ${suggest(chapter, ids)}`;
  return `No hay un capítulo «${chapter}».${alike.trimEnd()}\n\n${book.index}\n\n${HOW_TO_ASK}\n`;
}
