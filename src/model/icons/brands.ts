import { z } from 'zod';
import { BRAND_PREFIX, VENDOR_PREFIX } from 'oak-format/engine/model/icons/names.js';

/** The small index the browser and the server search brands over. */
export const BrandIndexSchema = z.object({
  vendors: z.array(z.string()),
  /** Simple Icons entries as `[slug, title]`. */
  brands: z.array(z.tuple([z.string(), z.string()])),
});
export type BrandIndex = z.infer<typeof BrandIndexSchema>;

export interface BrandHit {
  slug: string;
  title: string;
}

/** Vendor product icons first ("cloud:…"), then Simple Icons brands ("si:…"), by substring of slug or title. */
export function searchBrandIndex(index: BrandIndex, query: string, limit = 40): BrandHit[] {
  const q = query.toLowerCase();
  const vendors = index.vendors
    .filter((key) => key.includes(q))
    .map((key) => ({ slug: `${VENDOR_PREFIX}${key}`, title: key }));
  const brands = index.brands
    .filter(([slug, title]) => slug.includes(q) || title.toLowerCase().includes(q))
    .map(([slug, title]) => ({ slug: `${BRAND_PREFIX}${slug}`, title }));
  return [...vendors, ...brands].slice(0, limit);
}
