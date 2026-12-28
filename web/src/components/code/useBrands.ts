import { useEffect, useMemo, useState } from 'react';
import type { Suggestion } from 'oak-format/engine/analysis/types.js';
import { BRAND_PREFIX } from 'oak-format/engine/model/icons/names.js';
import { api } from '../../api/client';
import type { BrandIcon } from '../../api/schemas';

const NONE: readonly BrandIcon[] = [];

/** The logos that go with what is written after `si:`: the engine does not carry their catalogue. `quote` goes before each one. */
export function useBrands(query: string | undefined, quote: '"' | ''): readonly Suggestion[] {
  const [found, setFound] = useState<{ query: string; brands: readonly BrandIcon[] }>();
  useEffect(() => {
    if (query === undefined) return;
    let isAsked = true;
    api.icons(`${BRAND_PREFIX}${query}`).then(
      (brands) => isAsked && setFound({ query, brands }),
      () => isAsked && setFound({ query, brands: NONE }),
    );
    return () => {
      isAsked = false;
    };
  }, [query]);
  const brands = found && found.query === query ? found.brands : NONE;
  return useMemo(() => brands.map(({ slug, title }): Suggestion => ({ label: slug, insert: `${quote}${slug}"`, help: title, picture: { kind: 'icon', name: slug } })), [brands, quote]);
}
