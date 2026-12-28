import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import { writeIconLibFixture } from '../test-utils/icon-lib-fixture.js';
import { useIconLibsDir } from 'oak-format/engine/icon-libs.js';
import { MINIMAL_SPECS, issuePaths } from 'oak-format/engine/test-utils.js';
import { DIAGRAM_TYPES, type DiagramSpecInput } from 'oak-format/engine/types.js';
import { boxOf, viewBoxOf } from 'oak-format/engine/svg.js';
import { commentAnchors, diagramIds, parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import { svgFrame } from 'oak-format/engine/render/test-helpers.js';

const FLOW: DiagramSpecInput = {
  type: 'flow',
  nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }],
  edges: [{ from: 'a', to: 'b' }],
};

const SHAPES = [
  { id: 'r1', kind: 'rect' as const, x: 10, y: 10, width: 100, height: 40, text: 'Revisar esto', color: 'amber' as const, group: 'g' },
  { id: 'e1', kind: 'ellipse' as const, x: 20, y: 70, text: 'Óvalo' },
  { id: 'd1', kind: 'diamond' as const, x: 140, y: 10, width: 80, height: 60 },
  { id: 't1', kind: 'text' as const, x: 600, y: 400, text: 'Una nota larga que se corta en varias líneas', width: 120, fill: true, color: 'gray' as const },
  { id: 'a1', kind: 'arrow' as const, x: -50, y: -30, x2: 40, y2: 20, text: 'mira', color: 'red' as const },
];

describe('shape and comment schemas', () => {
  it('fills defaults and keeps every field', () => {
    const spec = parseDiagram({ ...FLOW, shapes: [SHAPES[0]], comments: [{ id: 'c', x: 1, y: 2, text: 'hola' }] });
    expect(spec.shapes?.[0]).toMatchObject({ id: 'r1', fill: false, group: 'g' });
    expect(spec.comments?.[0]).toEqual({ id: 'c', x: 1, y: 2, text: 'hola', resolved: false, replies: [] });
  });

  it('rejects arrows without an end, non-positive sizes, repeated ids and bad dates', () => {
    const bad = (extra: object): string[] => {
      try {
        parseDiagram({ ...FLOW, ...extra });
      } catch (err) {
        if (err instanceof ZodError) return issuePaths(err);
      }
      return [];
    };
    expect(bad({ shapes: [{ id: 's', kind: 'arrow', x: 0, y: 0 }] })).toEqual(['shapes.0.x2']);
    expect(bad({ shapes: [{ id: 's', kind: 'icon', x: 0, y: 0 }] })).toEqual(['shapes.0.icon']);
    expect(bad({ shapes: [{ id: 's', kind: 'rect', x: 0, y: 0, width: 0, height: -1 }] })).toEqual(['shapes.0.width', 'shapes.0.height']);
    expect(bad({ shapes: [SHAPES[0], SHAPES[0]] })).toEqual(['shapes.1.id']);
    expect(bad({ comments: [{ id: 'c', x: 0, y: 0, text: 'x', at: 'ayer' }] })).toEqual(['comments.0.at']);
    expect(bad({ comments: [{ id: 'c', x: 0, y: 0, text: 'x' }, { id: 'c', x: 0, y: 0, text: 'y' }] })).toEqual(['comments.1.id']);
  });
});

describe('overlay rendering', () => {
  it.each(DIAGRAM_TYPES)('draws shapes over the %s starter and grows the frame', async (type) => {
    const plain = await renderDiagram(parseDiagram(MINIMAL_SPECS[type]));
    const out = await renderDiagram(parseDiagram({ ...MINIMAL_SPECS[type], shapes: SHAPES }));
    const frame = svgFrame(out.svg);
    expect(frame.width).toBeCloseTo(out.width, 0);
    expect(frame.height).toBeCloseTo(out.height, 0);
    const [x, y, w, h] = frame.viewBox;
    expect(x).toBeLessThanOrEqual(-50 - 16);
    expect(y).toBeLessThanOrEqual(-30 - 16);
    expect(x + w).toBeGreaterThanOrEqual(Math.max(720, (viewBoxOf(plain.svg)?.width ?? 0)));
    expect(y + h).toBeGreaterThan(400);
    expect(out.svg.match(/class="oak-shape /g)).toHaveLength(SHAPES.length);
    expect(out.svg).toMatch(/<g class="oak-shapes">(?:(?!<g class="oak-shapes">).)*<\/g><\/svg>$/s);
  });

  it('marks each shape for hit-testing and styling', async () => {
    const out = await renderDiagram(parseDiagram({ ...FLOW, shapes: SHAPES }));
    expect(boxOf(out.svg, 'r1')).toEqual({ x: 10, y: 10, width: 100, height: 40 });
    expect(out.svg).toContain('class="oak-shape sh-rect sh-amber" data-id="r1"');
    expect(out.svg).toContain('data-group="g"');
    expect(out.svg).toContain('class="oak-shape sh-text sh-gray sh-fill" data-id="t1"');
    expect(out.svg).toContain('data-ends="-50,-30,40,20"');
    expect(out.svg).toContain('<ellipse class="sh-body"');
    expect(out.svg).toContain('>Revisar esto</text>');
    expect((out.svg.match(/class="sh-t"/g) ?? []).length).toBeGreaterThan(3);
    const auto = boxOf(out.svg, 'e1');
    expect(auto?.width).toBeGreaterThan(0);
  });

  it('never draws comments and leaves a diagram without shapes untouched', async () => {
    const plain = await renderDiagram(parseDiagram(FLOW));
    const out = await renderDiagram(parseDiagram({ ...FLOW, comments: [{ id: 'c', x: 5000, y: 5000, on: 'a', text: 'secreto' }] }));
    expect(out).toEqual(plain);
    expect(out.svg).not.toContain('secreto');
  });

  it('checks shape ids against diagram ids and comment targets', async () => {
    expect(() => parseDiagram({ ...FLOW, shapes: [{ id: 'a', kind: 'text', x: 0, y: 0, text: 'x' }] })).toThrow('Forma a');
    await expect(renderDiagram(parseDiagram({ ...FLOW, comments: [{ id: 'c', x: 0, y: 0, on: 'zz', text: 'x' }] }))).rejects.toThrow('no existe el elemento "zz"');
    await expect(renderDiagram(parseDiagram({ ...FLOW, shapes: [SHAPES[0]], comments: [{ id: 'c', x: 0, y: 0, on: 'r1', text: 'x' }] }))).resolves.toBeDefined();
  });

  it('keeps the table, list and partial-rect fields', () => {
    const spec = parseDiagram({
      ...FLOW,
      shapes: [
        { id: 't1', kind: 'table', x: 0, y: 0, rows: [['A', 'B']], header: true, colWidths: [2, 1], rowHeights: [1, 2] },
        { id: 'l1', kind: 'list', x: 0, y: 0, rows: [['uno']], header: true, listStyle: 'number' },
        { id: 'p1', kind: 'partial-rect', x: 0, y: 0, sides: ['top', 'left'] },
      ],
    });
    expect(spec.shapes?.[0]).toMatchObject({ rows: [['A', 'B']], header: true, colWidths: [2, 1], rowHeights: [1, 2] });
    expect(spec.shapes?.[1]).toMatchObject({ listStyle: 'number', header: true });
    expect(spec.shapes?.[2]).toMatchObject({ sides: ['top', 'left'] });
  });

  it('draws library icons as use elements with a caption and delegates table shapes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'oak-overlay-icons-'));
    writeIconLibFixture(dir);
    useIconLibsDir(dir);
    try {
      const spec = parseDiagram({
        ...FLOW,
        shapes: [
          { id: 'i1', kind: 'icon', x: 10, y: 20, width: 64, height: 64, icon: 'aws4:lambda', text: 'Lambda' },
          { id: 't1', kind: 'table', x: 120, y: 10, width: 120, height: 80, rows: [['A', 'B']], header: true },
        ],
      });
      const out = await renderDiagram(spec);
      expect(out.svg).toContain('<use href="#ix-aws4--lambda"');
      expect(out.svg).toContain('<symbol id="ix-aws4--lambda" viewBox="0 0 24 24">');
      expect(out.svg).toContain('>Lambda</text>');
      const box = boxOf(out.svg, 'i1');
      expect(box?.width).toBeGreaterThanOrEqual(64);
      expect(box?.height).toBeGreaterThan(64);
      const table = /<g class="oak-shape[^"]*" data-id="t1"[\s\S]*?<\/g>/.exec(out.svg)?.[0] ?? '';
      expect(table).toContain('<rect class="sh-body"');
      expect(out.svg).toContain('data-kind="icon"');
    } finally {
      useIconLibsDir();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('collects ids of nested elements only', () => {
    const spec = parseDiagram({ type: 'architecture', zones: [{ id: 'z', title: 'Z', nodes: [{ id: 'n', title: 'N' }] }], edges: [], shapes: [{ id: 's', kind: 'text', x: 0, y: 0 }] });
    expect([...diagramIds(spec)].sort()).toEqual(['n', 'z']);
  });
});

describe('commentAnchors', () => {
  it('pins attached comments to the element and the rest to their own x, y', async () => {
    const spec = parseDiagram({
      ...FLOW,
      shapes: [SHAPES[0]],
      comments: [
        { id: 'c1', x: 1, y: 2, on: 'b', text: 'en b' },
        { id: 'c2', x: 30, y: 40, text: 'suelto', resolved: true },
        { id: 'c3', x: 0, y: 0, on: 'r1', text: 'en la forma' },
      ],
    });
    const rendered = await renderDiagram(spec);
    const b = boxOf(rendered.svg, 'b');
    const [c1, c2, c3] = commentAnchors(spec, rendered);
    expect(c1).toMatchObject({ id: 'c1', x: (b?.x ?? 0) + (b?.width ?? 0), y: b?.y, attached: true, on: 'b', resolved: false });
    expect(c2).toMatchObject({ id: 'c2', x: 30, y: 40, attached: false, resolved: true });
    expect(c3).toMatchObject({ x: 110, y: 10, attached: true });
  });

  it('follows the corner of a turned element', async () => {
    const spec = parseDiagram({
      type: 'flow',
      nodes: [{ id: 'a', rotate: 90 }],
      edges: [],
      positions: { a: { x: 100, y: 100 } },
      comments: [{ id: 'c1', x: 0, y: 0, on: 'a', text: 'girado' }],
    });
    const rendered = await renderDiagram(spec);
    const [pin] = commentAnchors(spec, rendered);
    const b = boxOf(rendered.svg, 'a') ?? { x: 0, y: 0, width: 0, height: 0 };
    expect(pin?.x).toBeCloseTo(b.x + (b.width + b.height) / 2);
    expect(pin?.y).toBeCloseTo(b.y + (b.width + b.height) / 2);
  });
});
