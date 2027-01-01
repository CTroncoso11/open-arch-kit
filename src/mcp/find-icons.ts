import { resolveIcon } from 'oak-format/engine/icons.js';
import { BRAND_PREFIX } from 'oak-format/engine/model/icons/names.js';
import { ICON_LIB_LABEL, type IconHit } from 'oak-format/engine/model/icons/index.js';
import type { Tech } from 'oak-format/engine/tech.js';
import { matchIcons, type IconMatches, type IconShelf } from '../icon-match.js';
import { searchBrands, searchIconLibs } from '../icon-search.js';
import type { Data } from './result.js';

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

export const libIconData = ({ name, title, lib, category }: IconHit): Data => ({ name, title, library: ICON_LIB_LABEL[lib], ...(category.length > 0 ? { category } : {}) });

export const techData = ({ key, title, stereotype, icon }: Tech): Data => ({ key, title, stereotype, icon });

export const iconMatchesData = ({ query, concepts, icons, tech, libs, brands }: IconMatches): Data => ({
  concept: query,
  matched: concepts,
  icons,
  tech: tech.map(techData),
  libraryIcons: libs.map(libIconData),
  logos: brands.map(({ slug, title }) => ({ slug, title })),
});
