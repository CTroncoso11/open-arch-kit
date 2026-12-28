import { describe, expect, it } from 'vitest';
import { LOCAL_ICONS } from 'oak-format/engine/icons.js';
import { vendorIconNames } from './icon-search.js';
import { iconSprite, STARTER_TYPES, STARTERS, vocab } from './live-data.js';
import { TECH } from 'oak-format/engine/tech.js';
import { DIAGRAM_TYPES, DiagramSpecSchema, PagesSpecSchema } from 'oak-format/engine/types.js';

const DIAGRAM_STARTERS = DIAGRAM_TYPES.map((type) => [type, STARTERS[type]] as const);

describe('STARTERS', () => {
  it('STARTER_TYPES covers every diagram type plus pages, and STARTERS has exactly those keys', () => {
    expect([...STARTER_TYPES]).toEqual([...DIAGRAM_TYPES, 'pages']);
    expect(Object.keys(STARTERS).sort()).toEqual([...STARTER_TYPES].sort());
  });

  it.each(DIAGRAM_STARTERS)('the %s starter is a valid diagram of that type', (type, input) => {
    const r = DiagramSpecSchema.safeParse(input);
    expect(r.success ? [] : r.error.issues).toEqual([]);
    expect(r.success && r.data.type).toBe(type);
  });

  it('the pages starter is a valid one-page document', () => {
    const r = PagesSpecSchema.safeParse(STARTERS.pages);
    expect(r.success ? [] : r.error.issues).toEqual([]);
    expect(r.success && r.data.pages.map((p) => p.id)).toEqual(['pagina-1']);
  });
});

describe('vocab', () => {
  const v = vocab();

  it('lists every tech with a resolved icon id and a color only for brands', () => {
    expect(v.tech).toHaveLength(TECH.size);
    for (const t of v.tech) {
      expect(t.icon, t.key).toMatch(/^(i|si|vi)-/);
      if (t.icon?.startsWith('si-')) expect(t.color, t.key).toMatch(/^#[0-9A-F]{6}$/i);
      else expect(t.color, t.key).toBeUndefined();
    }
  });

  it('lists local icons followed by vendor icons', () => {
    expect(v.icons).toEqual([...LOCAL_ICONS, ...vendorIconNames()]);
  });

  it('exposes non-empty enums that match the schemas', () => {
    for (const [name, values] of Object.entries(v.enums)) expect(values.length, name).toBeGreaterThan(0);
    expect([...(v.enums.type ?? [])].sort()).toEqual([...DIAGRAM_TYPES].sort());
    expect(v.enums.iconColor).toEqual(['theme', 'brand']);
    expect(v.enums.scale).toEqual(['auto', 'day', 'week', 'month']);
  });
});

describe('iconSprite', () => {
  const sprite = iconSprite();
  const ids = [...sprite.matchAll(/<symbol\b[^>]*\bid="([^"]+)"/g)].map((m) => m[1]);

  it('is one SVG element', () => {
    expect(sprite.startsWith('<svg xmlns="http://www.w3.org/2000/svg">')).toBe(true);
    expect(sprite.endsWith('</svg>')).toBe(true);
  });

  it('has a symbol for every local icon', () => {
    for (const name of LOCAL_ICONS) expect(ids, name).toContain(`i-${name}`);
  });

  it('has a symbol for every brand and vendor icon of the tech catalog', () => {
    for (const t of vocab().tech) if (t.icon && !t.icon.startsWith('i-')) expect(ids, t.key).toContain(t.icon);
  });

  it('declares each symbol id once', () => {
    expect(new Set(ids).size).toBe(ids.length);
  });
});
