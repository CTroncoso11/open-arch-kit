import { describe, expect, it } from 'vitest';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import { brandSearchIndex, searchBrands, vendorIconNames } from '../../icon-search.js';
import { iconSymbols, isIconName, LOCAL_ICONS, resolveIcon } from 'oak-format/engine/icons.js';
import { brandMap } from 'oak-format/engine/platform/node-icons.js';
import { WITHHELD_BRANDS, WITHHELD_VENDORS } from 'oak-format/engine/model/icons/withheld.js';

const slugs = Object.keys(WITHHELD_BRANDS);

describe('the logos that Oak does not carry', () => {
  it.each(slugs)('si:%s is an icon of Oak, so a file that has it is still drawn', (slug) => {
    const name = `si:${slug}`;
    expect(isIconName(name)).toBe(true);
    expect(resolveIcon(name)).toEqual({ kind: 'local', id: `i-${WITHHELD_BRANDS[slug]}` });
    expect(LOCAL_ICONS).toContain(WITHHELD_BRANDS[slug]);
  });

  it.each(Object.entries(WITHHELD_VENDORS))('cloud:%s is an icon of Oak too', (key, local) => {
    expect(resolveIcon(`cloud:${key}`)).toEqual({ kind: 'local', id: `i-${local}` });
    expect(vendorIconNames()).not.toContain(`cloud:${key}`);
    expect(iconSymbols(`<use href="#vi-${key}"/>`)).toBe('');
  });

  it('are in no symbol, in one colour or in their own', () => {
    for (const slug of slugs) expect(iconSymbols(`<use href="#si-${slug}"/><use href="#sl-${slug}"/>`), slug).toBe('');
  });

  it('are all the ones whose licence does not allow commercial use or changes, or asks for itself', async () => {
    const listed = Object.values(await import('simple-icons')).filter((icon) => 'slug' in icon);
    /** Their owners have a newer licence that allows both. */
    const changed = ['misskey', 'robotframework'];
    const closed = listed.filter(({ slug, license }) => /-N[CD]\b|GPL/.test(license?.type ?? '') && !changed.includes(slug));
    expect(closed.length).toBeGreaterThan(20);
    expect(closed.map(({ slug }) => slug).filter((slug) => !slugs.includes(slug))).toEqual([]);
  });

  it('are not offered in a search', () => {
    const offered = brandSearchIndex().brands.map(([slug]) => slug);
    expect(offered.length).toBe(brandMap().size);
    expect(slugs.filter((slug) => offered.includes(slug))).toEqual([]);
    expect(searchBrands('vue').map(({ slug }) => slug)).not.toContain('si:vuedotjs');
  });

  it('draw the box of a technology that had one', async () => {
    const { svg } = await renderDiagram(parseDiagram({ type: 'flow', nodes: [{ id: 'a', tech: 'vue' }, { id: 'b', label: 'B', icon: 'si:tauri' }], edges: [{ from: 'a', to: 'b' }] }));
    expect(svg).toContain('href="#i-browser"');
    expect(svg).toContain(`href="#i-${WITHHELD_BRANDS.tauri}"`);
    expect(svg).toContain('Vue');
    expect(svg).not.toMatch(/s[il]-(?:vuedotjs|tauri)/);
  });
});
