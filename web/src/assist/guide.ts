import { guideBook, type GuideBook } from '../../../src/assist/guide-book.ts';
import type { EditFormat } from '../../../src/assist/prompt.ts';

const books = new Map<EditFormat, Promise<GuideBook>>();

async function read(format: EditFormat): Promise<GuideBook> {
  const raw =
    format === 'oak'
      ? await import(/* loaded only when the assistant needs the .oak guide */ '../../../docs/DSL.md?raw')
      : await import(/* loaded only when the assistant needs the JSON guide */ '../../../docs/GUIDE.md?raw');
  return guideBook(format, raw.default);
}

/** The guide of a format, loaded the first time it is asked for. A load that fails is tried again. */
export function loadGuideBook(format: EditFormat): Promise<GuideBook> {
  let book = books.get(format);
  if (!book) {
    book = read(format).catch((error: unknown) => {
      books.delete(format);
      throw error;
    });
    books.set(format, book);
  }
  return book;
}
