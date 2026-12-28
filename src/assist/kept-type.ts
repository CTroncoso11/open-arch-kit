import { isPagesDoc, pagesOf, type JsonObject } from '../model/index.js';

export interface Conversion {
  /** The page that has another type; missing when the whole file does. */
  page?: string;
  from: string;
  to: string;
}

const PAGES = 'pages';
const typeOf = (data: JsonObject): string => (isPagesDoc(data) ? PAGES : typeof data.type === 'string' ? data.type : '');

/** The diagrams that have another type than before. To put a diagram in a page of a document keeps it. */
export function conversions(before: JsonObject | undefined, after: JsonObject | undefined): Conversion[] {
  if (!before || !after) return [];
  const [from, to] = [typeOf(before), typeOf(after)];
  if (from === PAGES && to === PAGES) {
    const now = new Map(pagesOf(after).map(({ id, type }) => [id, type]));
    return pagesOf(before).flatMap(({ id, type }) => {
      const next = now.get(id);
      return type === undefined || next === undefined || next === type ? [] : [{ page: id, from: type, to: next }];
    });
  }
  if (from === '' || from === to || (to === PAGES && pagesOf(after).some(({ type }) => type === from))) return [];
  return [{ from, to: to || 'none' }];
}
