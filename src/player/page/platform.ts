import type { ResolvedIcon } from 'oak-format/engine/icons.js';
import { drawLang, wordsIn } from 'oak-format/engine/words.js';
import type { Platform } from 'oak-format/engine/platform/types.js';
import type { PagePlay } from './data.js';

/* The platform of a page that plays a drawing: it brings its icons, and it neither orders diagrams nor reads files. */

const icons = new Map<string, ResolvedIcon>();
const symbols = new Map<string, string>();

export function bringIcons(play: Pick<PagePlay, 'icons' | 'symbols'>): void {
  for (const [name, icon] of Object.entries(play.icons)) icons.set(name, icon);
  for (const [id, symbol] of Object.entries(play.symbols)) symbols.set(id, symbol);
}

const missing = (what: string): Error => new Error(`${what}: not in a page`);

export const platform: Platform = {
  theme: () => ({ css: '', defs: '' }),
  icons: { resolve: (name) => icons.get(name), symbol: (id) => symbols.get(id) },
  elk: () => Promise.reject(missing('elk')),
  lang: { run: (lang, draw) => wordsIn(lang, draw), current: drawLang },
  files: {
    read: () => {
      throw missing('files');
    },
    resolve: () => {
      throw missing('files');
    },
  },
};
