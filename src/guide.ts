import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { suggest } from 'oak-format/engine/suggest.js';
import { chapterOf, guideBook, type GuideBook } from './assist/guide-book.js';
import { GUIDE_TOOLS_NOTE } from './assist/guide-note.js';
import { ROOT } from './root.js';

type GuideTopic = 'json' | 'dsl';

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

interface GuideAnswer {
  topic: GuideTopic;
  chapter?: string;
  text: string;
  /** The chapters that can be asked for, given with the first answer. */
  chapters?: { id: string; teaches: string }[];
}

/** What the MCP tool `guide` answers: the core and the index, one chapter, or everything with `all`. */
export function guideAnswer(topic: GuideTopic = 'json', chapter?: string): GuideAnswer {
  if (chapter === 'all') return { topic, chapter, text: guideText(topic) };
  const book = guideBookOf(topic);
  const chapters = book.chapters.map(({ id, teaches }) => ({ id, teaches }));
  if (chapter === undefined) return { topic, text: book.core, chapters };
  if (chapter === 'core') return { topic, chapter, text: book.core };
  const found = chapterOf(book, chapter);
  if (found) return { topic, chapter, text: found.text };
  const ids = chapters.map(({ id }) => id);
  const alike = ids.filter((id) => suggest(chapter, [id]) !== '' || (chapter.length > 2 && (id.includes(chapter) || chapter.includes(id))));
  throw new Error(`There is no chapter "${chapter}" in the guide "${topic}".${alike.length > 0 ? ` Alike: ${alike.join(', ')}.` : ''} Chapters: ${ids.join(', ')}; "all" gives the whole guide.`);
}
