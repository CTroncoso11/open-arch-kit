import { FileKindSchema } from '../../../api/schemas';
import type { PageInfo } from 'oak-format/engine/model/pages.js';
import { normalize } from '../../canvas/find';
import { KIND_LABEL } from '../kinds';

/** What a page is: its type of diagram; nothing for a page that shows another file. */
export function kindOfPage({ type }: PageInfo): string {
  const kind = FileKindSchema.safeParse(type);
  return kind.success ? KIND_LABEL[kind.data] : '';
}

/** The pages with every word of `typed` in their name, type or file; a number is also the place of a page. */
export function searchPages(pages: readonly PageInfo[], typed: string): PageInfo[] {
  const words = normalize(typed).split(/\s+/).filter(Boolean);
  return pages.filter((page) => {
    const about = normalize(`${page.name} ${kindOfPage(page)} ${page.file ?? ''}`);
    return words.every((word) => about.includes(word) || word === String(page.index + 1));
  });
}
