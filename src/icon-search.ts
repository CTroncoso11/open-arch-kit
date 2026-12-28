import { nodeIconCatalog } from 'oak-format/engine/icon-libs.js';
import { VENDOR_PREFIX, type IconHit, type IconLibId } from 'oak-format/engine/model/icons/index.js';
import { searchBrandIndex, type BrandIndex } from './model/icons/brands.js';
import { brandMap, vendorIcons } from 'oak-format/engine/platform/node-icons.js';

export function searchIconLibs(query: string, limit = 40, lib?: IconLibId): readonly IconHit[] {
  return nodeIconCatalog.search(query, limit, lib);
}

export function vendorIconNames(): string[] {
  return Object.keys(vendorIcons()).map((k) => `${VENDOR_PREFIX}${k}`);
}

let brandIndexCache: BrandIndex | undefined;

/** The index the build writes to `brands.json`, from the Node catalog. */
export function brandSearchIndex(): BrandIndex {
  return (brandIndexCache ??= {
    vendors: Object.keys(vendorIcons()),
    brands: [...brandMap().values()].map((icon): [string, string] => [icon.slug, icon.title]),
  });
}

/** Vendor product icons first ("cloud:…"), then Simple Icons brands ("si:…"). */
export function searchBrands(query: string, limit = 40): { slug: string; title: string }[] {
  return searchBrandIndex(brandSearchIndex(), query, limit);
}
