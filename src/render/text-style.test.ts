import { describe, expect, it } from 'vitest';
import { DiagramSpecSchema, type DiagramSpecInput } from 'oak-format/engine/types.js';
import { exportMermaid } from '../convert/to-mermaid/index.js';
import { renderDiagram } from 'oak-format/engine/render/index.js';
import { shapeTextAlign, textLook, textStyleOf } from 'oak-format/engine/render/text-style.js';

const STYLE = { textColor: '#7c3aed', font: 'serif', fontSize: 16, align: 'right', valign: 'bottom' } as const;

const specs: Record<string, [DiagramSpecInput, DiagramSpecInput]> = {
  flow: [
    { type: 'flow', nodes: [{ id: 'a', label: 'Validar pedido', sub: 'regla' }, { id: 'd', kind: 'decision', label: 'Ok' }, { id: 'n', kind: 'note', label: 'Nota' }], edges: [{ from: 'a', to: 'd' }] },
    { type: 'flow', nodes: [{ id: 'a', label: 'Validar pedido', sub: 'regla', ...STYLE }, { id: 'd', kind: 'decision', label: 'Ok', ...STYLE }, { id: 'n', kind: 'note', label: 'Nota', ...STYLE }], edges: [{ from: 'a', to: 'd' }] },
  ],
  architecture: [
    { type: 'architecture', nodes: [{ id: 'a', title: 'API', icon: 'server', lines: ['uno', 'dos'] }], edges: [] },
    { type: 'architecture', nodes: [{ id: 'a', title: 'API', icon: 'server', lines: ['uno', 'dos'], ...STYLE }], edges: [] },
  ],
  state: [
    { type: 'state', states: [{ id: 'a', label: 'Activo', entry: 'init' }, { id: 'c', kind: 'choice', label: '?' }], transitions: [] },
    { type: 'state', states: [{ id: 'a', label: 'Activo', entry: 'init', ...STYLE }, { id: 'c', kind: 'choice', label: '?', ...STYLE }], transitions: [] },
  ],
  er: [
    { type: 'er', entities: [{ id: 'user', label: 'Usuario', columns: [{ name: 'id', key: 'pk' }] }], relations: [] },
    { type: 'er', entities: [{ id: 'user', label: 'Usuario', fill: '#fde68a', stroke: '#b07d00', ...STYLE, columns: [{ name: 'id', key: 'pk' }] }], relations: [] },
  ],
  class: [
    { type: 'class', classes: [{ id: 'A', stereotype: 'interface', attributes: ['+x: int'], methods: ['run()'] }], relations: [] },
    { type: 'class', classes: [{ id: 'A', stereotype: 'interface', attributes: ['+x: int'], methods: ['run()'], fill: '#0b4f59', stroke: '#123456', ...STYLE }], relations: [] },
  ],
  shapes: [
    { type: 'flow', nodes: [{ id: 'a', label: 'A' }], edges: [], shapes: [{ id: 's1', kind: 'rect', x: 0, y: 0, width: 200, height: 80, text: 'Hola mundo' }, { id: 's2', kind: 'text', x: 0, y: 120, text: 'Nota' }] },
    { type: 'flow', nodes: [{ id: 'a', label: 'A' }], edges: [], shapes: [{ id: 's1', kind: 'rect', x: 0, y: 0, width: 200, height: 80, text: 'Hola mundo', ...STYLE }, { id: 's2', kind: 'text', x: 0, y: 120, text: 'Nota', ...STYLE }] },
  ],
};

describe.each(Object.entries(specs))('text style on %s', (name, [plain, styled]) => {
  it('writes colour, font, size and anchor into the text, with no NaN', async () => {
    const out = await renderDiagram(DiagramSpecSchema.parse(styled));
    expect(out.svg).toContain('fill:#7c3aed');
    expect(out.svg).toContain("font-family:Georgia,'Times New Roman',serif");
    expect(out.svg).toContain('font-size:');
    if (name !== 'er') expect(out.svg).toContain('text-anchor="end"');
    expect(out.svg).not.toContain('NaN');
    expect(out.width).toBeGreaterThan(0);
  });

  it('leaves the look untouched when no field is set', async () => {
    const out = await renderDiagram(DiagramSpecSchema.parse(plain));
    expect(out.svg).not.toMatch(/font-family:|font-size:|fill:#7c3aed/);
  });
});

describe('text style placement', () => {
  it('grows an auto-sized flow node with the font size', async () => {
    const size = async (fontSize?: number): Promise<number> =>
      (await renderDiagram(DiagramSpecSchema.parse({ type: 'flow', nodes: [{ id: 'a', label: 'Validar el pedido del cliente', ...(fontSize ? { fontSize } : {}) }], edges: [] }))).width;
    expect(await size(24)).toBeGreaterThan(await size());
  });

  it('moves a left-aligned architecture title away from the icon tile only to its right', async () => {
    const svg = (await renderDiagram(DiagramSpecSchema.parse({ type: 'architecture', nodes: [{ id: 'a', title: 'API', icon: 'server', align: 'right' }], edges: [] }))).svg;
    const x = Number(/<text x="([\d.]+)"[^>]*class="t-title"[^>]*text-anchor="end"/.exec(svg)?.[1]);
    const tile = Number(/class="ic-tile" x="([\d.]+)"/.exec(svg)?.[1]);
    expect(x).toBeGreaterThan(tile + 28);
  });

  it('shifts the first line down for bottom and up for top', async () => {
    const first = async (valign: 'top' | 'bottom'): Promise<number> => {
      const svg = (await renderDiagram(DiagramSpecSchema.parse({ type: 'flow', nodes: [{ id: 'a', label: 'Uno', sub: 'x'.repeat(4), valign }], edges: [] }))).svg;
      return Number(/<text x="[\d.]+" y="([\d.]+)" class="t-lbl"/.exec(svg)?.[1]);
    };
    expect(await first('bottom')).toBeGreaterThan(await first('top'));
  });

  it('measures wider for hand and serif fonts', () => {
    const base = { size: 10 };
    expect(textLook({ font: 'hand' }, 10).measure(base).size).toBeGreaterThan(textLook({ font: 'serif' }, 10).measure(base).size);
    expect(textLook({ font: 'mono' }, 10).measure(base).mono).toBe(true);
    expect(textLook({ fontSize: 20 }, 10).k).toBe(2);
  });

  it('does not let a free colour reach the SVG unchecked', () => {
    expect(textLook({ textColor: 'red;stroke:url(x)' as never }, 10).attr(10)).toBe('');
  });

  it('gives the resolved colour and font stack to whoever draws the text outside the SVG (the inline editor)', () => {
    expect(textLook({ textColor: 'red', font: 'serif' }, 10)).toMatchObject({ color: '#b23a48', family: "Georgia,'Times New Roman',serif" });
    expect(textLook({}, 10)).toMatchObject({ color: undefined, family: undefined });
  });

  it('reads only the text style fields of a spec object, and none when one is invalid', () => {
    expect(textStyleOf({ id: 'a', label: 'x', align: 'left', valign: 'top', font: 'mono', fontSize: 14, textColor: 'teal' })).toEqual({ align: 'left', valign: 'top', font: 'mono', fontSize: 14, textColor: 'teal' });
    expect(textStyleOf({ align: 'sideways' })).toEqual({});
    expect(textStyleOf(undefined)).toEqual({});
  });

  it('lays a text box like a note and centres the text of outlines when the shape sets no alignment', () => {
    expect(shapeTextAlign('text')).toEqual({ align: 'left', valign: 'top' });
    expect(shapeTextAlign('ellipse')).toEqual({ align: 'center', valign: 'middle' });
  });
});

describe('Mermaid export', () => {
  it('reports the text style and the new colours as losses on ER and class', () => {
    for (const [, styled] of [specs.er, specs.class].filter((s): s is [DiagramSpecInput, DiagramSpecInput] => s !== undefined)) {
      const { losses } = exportMermaid(DiagramSpecSchema.parse(styled));
      expect(losses.join('\n')).toContain('textColor');
      expect(losses.join('\n')).toContain('fill');
    }
  });
});
