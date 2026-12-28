import { resolveIcon } from 'oak-format/engine/icons.js';
import { BRAND_PREFIX } from 'oak-format/engine/model/icons/names.js';
import { iconMatchesText, matchIcons, type IconMatches, type IconShelf } from '../icon-match.js';
import { searchBrands, searchIconLibs } from '../icon-search.js';

export { iconHitRow } from '../icon-match.js';

const SHELF: IconShelf = {
  brands: searchBrands,
  brandTitle: (slug) => {
    const icon = resolveIcon(`${BRAND_PREFIX}${slug}`);
    return icon?.kind === 'brand' ? icon.title : undefined;
  },
  libs: searchIconLibs,
};

/** Icons, tech keys and brand logos for a concept in Spanish or English ("cola de mensajes", "pago", "database"). */
export const findIconsFor = (concept: string): IconMatches => matchIcons(concept, SHELF);

export const describeIconMatches = (matches: IconMatches): string => iconMatchesText(matches, ' o usa list_icons / list_tech');
