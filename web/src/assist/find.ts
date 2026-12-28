import { iconMatchesText, matchIcons, type IconShelf } from '../../../src/icon-match.ts';
import { BrandIndexSchema, searchBrandIndex } from '../../../src/model/icons/brands.ts';
import { CATALOG } from 'oak-format/engine/model/catalog.js';
import { matchesSearch } from 'oak-format/engine/model/search.js';
import { panelJson } from '../api/client';
import { useIcons } from '../store/icons';

const SHAPE_LIMIT = 12;

/** The same catalogues as in Node, from the files of the panel. */
async function shelf(): Promise<IconShelf> {
  const [index] = await Promise.all([panelJson('brands.json', BrandIndexSchema), useIcons.getState().loadAllIndexes()]);
  const titles = new Map(index.brands);
  const catalog = useIcons.getState().catalog();
  return {
    brands: (query, limit) => searchBrandIndex(index, query, limit),
    brandTitle: (slug) => titles.get(slug),
    libs: (query, limit) => catalog.search(query, limit),
  };
}

function shapesText(words: string): string {
  const found = CATALOG.filter(({ id, label, keywords }) => matchesSearch(`${id} ${label} ${keywords.join(' ')}`, words)).slice(0, SHAPE_LIMIT);
  return [`Formas (shape):${found.length > 0 ? '' : ' (ninguna)'}`, ...found.map(({ id, label, kind }) => `- ${id}  ${label} · ${kind === 'free' ? 'libre' : kind}`)].join('\n');
}

/** Icons, technologies and shapes that fit some words, as text for a model. */
export async function findFor(words: string): Promise<string> {
  return `${iconMatchesText(matchIcons(words, await shelf()))}\n\n${shapesText(words)}`;
}
