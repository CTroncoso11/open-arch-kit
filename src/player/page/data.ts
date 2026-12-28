import type { ResolvedIcon } from 'oak-format/engine/icons.js';
import type { DrawLang } from 'oak-format/engine/model/kinds.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import type { Delta } from '../heat.js';

/** What a page has inside to play one of its diagrams. */
export interface PagePlay {
  lang: DrawLang;
  diagram: JsonObject;
  /** The still drawing. */
  svg: string;
  /** The mark of this drawing in a page that has others. */
  scope?: string;
  /** The other instants of a heat map, in order; `svg` is the last one. */
  heat?: { column: string; names: string[]; drawings: Delta[] };
  /** The icons that its packets may bring. */
  icons: Record<string, ResolvedIcon>;
  symbols: Record<string, string>;
}

/** The element of the bar, with its data in the script that follows it. */
export const BAR_CLASS = 'oak-play';
