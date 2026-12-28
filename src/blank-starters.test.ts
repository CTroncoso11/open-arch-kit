import { describe, expect, it } from 'vitest';
import { parseOak, toOak } from 'oak-format/engine/dsl/index.js';
import { STARTER_TYPES, STARTERS } from './live-data.js';
import { diagramPageHtml } from 'oak-format/engine/page.js';
import { parsePages, renderPages } from './pages.js';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import { DIAGRAM_TYPES, DiagramSpecSchema } from 'oak-format/engine/types.js';

const clean = (text: string, label: string): void => {
  expect(text, `${label}: NaN`).not.toMatch(/NaN/);
  expect(text, `${label}: Infinity`).not.toMatch(/Infinity/);
  expect(text, `${label}: undefined`).not.toMatch(/="undefined"/);
};

describe('blank starters', () => {
  it.each(DIAGRAM_TYPES)('%s renders empty without NaN or Infinity, for canvas and export', async (type) => {
    const spec = parseDiagram(STARTERS[type]);
    for (const editor of [true, false]) {
      const rendered = await renderDiagram(spec, { editor });
      expect(rendered.svg).toContain('<svg');
      expect(Number.isFinite(rendered.width) && rendered.width > 0).toBe(true);
      expect(Number.isFinite(rendered.height) && rendered.height > 0).toBe(true);
      clean(rendered.svg, `${type} svg editor=${editor}`);
      clean(diagramPageHtml(spec, rendered), `${type} html editor=${editor}`);
    }
  });

  it.each(DIAGRAM_TYPES)('%s starts without a title, so the canvas opens empty', (type) => {
    expect(parseDiagram(STARTERS[type]).title).toBeUndefined();
  });

  it('pages renders one blank page', async () => {
    const doc = parsePages(STARTERS.pages);
    expect(doc.pages).toHaveLength(1);
    const rendered = await renderPages(doc, process.cwd());
    expect(rendered).toHaveLength(1);
    clean(rendered[0]?.rendered.svg ?? '', 'pages');
  });

  it('every starter type is covered', () => {
    expect([...STARTER_TYPES]).toEqual([...DIAGRAM_TYPES, 'pages']);
  });

  it.each(DIAGRAM_TYPES)('%s survives the .oak round trip', async (type) => {
    const before = DiagramSpecSchema.parse(STARTERS[type]);
    const text = toOak(STARTERS[type]);
    const parsed = parseOak(text);
    expect(parsed.errors).toEqual([]);
    const after = DiagramSpecSchema.parse(parsed.data);
    expect(after).toEqual(before);
    await renderDiagram(after);
  });

  it('pages survives the .oak round trip', () => {
    const text = toOak(STARTERS.pages);
    const parsed = parseOak(text);
    expect(parsed.errors).toEqual([]);
    expect(parsePages(parsed.data).pages.map((p) => p.id)).toEqual(['pagina-1']);
  });
});
