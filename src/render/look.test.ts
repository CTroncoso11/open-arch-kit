import { describe, expect, it } from 'vitest';
import { resolveLook } from 'oak-format/engine/model/look/resolve.js';
import { readFlowNode } from 'oak-format/engine/size/read.js';
import { DiagramSpecSchema, type DiagramSpecInput } from 'oak-format/engine/types.js';
import { renderDiagram } from 'oak-format/engine/render/index.js';
import { drawNodeAlone, drawShapeAlone } from './nodes/index.js';

type Fields = Record<string, string | number | boolean>;
type Weight = 'thin' | 'normal' | 'thick' | number;

const svgOf = async (input: DiagramSpecInput): Promise<string> => (await renderDiagram(DiagramSpecSchema.parse(input))).svg;

const TYPES = ['flow', 'architecture', 'er', 'class', 'state'] as const;
type GraphType = (typeof TYPES)[number];

/** Two boxes and a connection of each type; the first box and the connection take the fields. */
function graph(type: GraphType, box: Fields, edge: Fields = {}): DiagramSpecInput {
  const link = { from: 'a', to: 'b', label: 'va', ...edge };
  const nodes = [{ id: 'a', ...box }, { id: 'b' }];
  switch (type) {
    case 'flow':
      return { type, nodes, edges: [link] };
    case 'architecture':
      return { type, nodes: nodes.map((n) => ({ title: n.id, ...n })), edges: [link] };
    case 'er':
      return { type, entities: nodes, relations: [link] };
    case 'class':
      return { type, classes: nodes, relations: [{ ...link, fromCard: '1' }] };
    case 'state':
      return { type, states: nodes, transitions: [link] };
  }
}

const RELATIONS = ['er', 'class'] as const;
const GRAPHS = ['flow', 'architecture', 'state'] as const;

const openOf = (svg: string, cls: string, attr: string): string => new RegExp(`<g class="${cls}[^"]*"[^>]*${attr}[^>]*>`).exec(svg)?.[0] ?? '';
const boxOpen = (svg: string, id = 'a'): string => openOf(svg, 'oak-node', `data-id="${id}"`);
const after = (svg: string, open: string): string => svg.slice(svg.indexOf(open) + open.length);
const lineOf = (svg: string): string => /<path\b[^>]*>/.exec(after(svg, openOf(svg, 'oak-edge', 'data-index="0"')))?.[0] ?? '';
const endId = (svg: string, which: string): string => new RegExp(`marker-${which}:url\\(#([^)]+)\\)`).exec(lineOf(svg))?.[1] ?? '';
const strokeOf = (tag: string): number => Number(/stroke-width[:=]"?([\d.]+)/.exec(tag)?.[1]);

/** Marker of an id with the size it is drawn at on a line of `width`. */
function headSize(svg: string, id: string, width: number): { w: number; h: number } {
  const tag = new RegExp(`<marker id="${id}"[^>]*>`).exec(svg)?.[0] ?? '';
  const unit = tag.includes('userSpaceOnUse') ? 1 : width;
  const side = (name: string): number => Number(new RegExp(`${name}="([\\d.]+)"`).exec(tag)?.[1]) * unit;
  return { w: side('markerWidth'), h: side('markerHeight') };
}

describe.each(TYPES)('the border of a box in %s', (type) => {
  it.each<[Weight, number]>([['thin', 1], ['normal', 1.25], ['thick', 2.4], [5, 5], [0.5, 0.5]])('is %s wide: %s', async (weight, px) => {
    const svg = await svgOf(graph(type, { weight }));
    expect(boxOpen(svg)).toContain(`--nw:${px}`);
    expect(svg).toMatch(/class="[^"]* oak-bw[^"]*"/);
    expect(boxOpen(svg, 'b')).not.toContain('--nw');
  });

  it.each([['solid', 'none'], ['dashed', '6 4'], ['dotted', '0.1 3.6']])('is %s', async (line, dash) => {
    const svg = await svgOf(graph(type, { line }));
    expect(boxOpen(svg)).toMatch(new RegExp(`--nd:${dash}[";]`));
    expect(svg.match(/class="[^"]*\boak-bd\b[^"]*"/g)?.length).toBeGreaterThan(0);
  });

  it('keeps room between the dashes of a wide border', async () => {
    expect(boxOpen(await svgOf(graph(type, { line: 'dashed', weight: 10 })))).toContain('--nd:15 20');
  });

  it('fades inside its group, outside its shadow and its turn', async () => {
    const svg = await svgOf(graph(type, { opacity: 0.4, shadow: 'soft', rotate: 30 }));
    expect(boxOpen(svg)).not.toContain('opacity');
    expect(after(svg, boxOpen(svg))).toMatch(/^<g class="oak-own" opacity="0\.4"><g class="oak-shadow-soft">/);
  });

  it('writes nothing for what is not set', async () => {
    expect(await svgOf(graph(type, {}))).not.toMatch(/oak-own|oak-b[wd]|oak-wide|--n[wd]|opacity=|--wd|ew-/);
  });
});

it('gives a composite state its border and its opacity', async () => {
  const svg = await svgOf({ type: 'state', states: [{ id: 'z', weight: 4, line: 'dotted', opacity: 0.5, states: [{ id: 'a' }] }] });
  const zone = openOf(svg, 'oak-zone', 'data-id="z"');
  expect(zone).toContain('--nw:4;--nd:0.1 8');
  expect(after(svg, zone)).toMatch(/^<g class="oak-own" opacity="0\.5">/);
  expect(svg).toMatch(/class="sm-comp sm-outline oak-bw[^"]*oak-bd"/);
  expect(svg.match(/class="sm-comp [^"]*oak-bd"/g)).toHaveLength(2);
});

it('leaves no whole line under the dashes of a composite state', async () => {
  const svg = await svgOf({ type: 'state', format: 2, states: [{ id: 'z', dash: [6, 3], states: [{ id: 'a' }] }] });
  expect(svg.match(/class="sm-comp [^"]*oak-bd"/g)).toHaveLength(2);
});

describe.each(GRAPHS)('a connection of %s', (type) => {
  it('is as wide as its number, with a head whose size grows with the root', async () => {
    const plain = headSize(await svgOf(graph(type, {}, { color: 'red' })), 'oak-m-solid-b23a48-7', 1.4);
    const svg = await svgOf(graph(type, {}, { color: 'red', weight: 5.6 }));
    const width = strokeOf(lineOf(svg));
    expect(width).toBe(5.6);
    const id = /--em:url\(#([^)]+)\)/.exec(lineOf(svg))?.[1] ?? '';
    expect(headSize(svg, id, width).w).toBeCloseTo(plain.w * 2, 5);
  });

  it('does the same with the ends of the other class of head', async () => {
    const ends = { start: 'diamond', end: 'arrow' };
    const plain = await svgOf(graph(type, {}, ends));
    const svg = await svgOf(graph(type, {}, { ...ends, weight: 5.6 }));
    for (const which of ['start', 'end']) {
      const [wide, usual] = [headSize(svg, endId(svg, which), 5.6), headSize(plain, endId(plain, which), 1.4)];
      expect(wide.w).toBeCloseTo(usual.w * 2, 5);
      expect(wide.h).toBeCloseTo(usual.h * 2, 5);
    }
    expect(strokeOf(lineOf(svg))).toBe(5.6);
  });

  it('never shares the id of a head that differs, as several pages draw on one', async () => {
    const ends = { start: 'diamond', end: 'arrow' };
    const heads = new Map<string, string>();
    const looks: Fields[] = [{}, { weight: 16 }, { weight: 5.6 }, { weight: 1.4, color: 'red' }, { weight: 16, color: 'red' }, { weight: 16, start: 'circle' }];
    for (const own of looks) {
      for (const [head, id = ''] of (await svgOf(graph(type, {}, { ...ends, ...own }))).matchAll(/<marker id="(oak-(?:ed|m)-[^"]+)".*?<\/marker>/g)) {
        expect(heads.get(id) ?? head).toBe(head);
        heads.set(id, head);
      }
    }
  });

  it('gives the head of a width by number the colour its line has in each theme', async () => {
    const head = (svg: string): string => /<marker id="oak-m-.*?<\/marker>/.exec(svg)?.[0] ?? '';
    const wide = head(await svgOf(graph(type, {}, { weight: 12 })));
    expect(wide).toContain('style="color:var(--accent)"');
    expect(wide).toContain('fill="currentColor" stroke="currentColor"');
    expect(head(await svgOf(graph(type, {}, { weight: 12, color: 'red' })))).toContain('fill="#b23a48"');
    expect(head(await svgOf(graph(type, {}, { weight: 'thick' })))).toContain('fill="#c33c00"');
  });

  it('keeps the heads of the named widths', async () => {
    const ends = { start: 'diamond', end: 'arrow' };
    const heads = (svg: string): string[] => svg.match(/<marker id="oak-ed-[^>]*>/g) ?? [];
    expect(heads(await svgOf(graph(type, {}, { ...ends, weight: 'thick' })))).toEqual(heads(await svgOf(graph(type, {}, ends))));
  });

  it('keeps room between its dashes', async () => {
    expect(lineOf(await svgOf(graph(type, {}, { line: 'dashed', weight: 10 })))).toMatch(/class="[^"]*ew-wide[^"]*" style="[^"]*--wd:15 20/);
    expect(lineOf(await svgOf(graph(type, {}, { line: 'dotted', weight: 10 })))).toContain('--wd:0.1 20');
    expect(lineOf(await svgOf(graph(type, {}, { line: 'dashed', weight: 2 })))).not.toContain('ew-wide');
  });
});

describe.each(RELATIONS)('a relation of %s', (type) => {
  const markOf = (svg: string): string => /marker-(?:start|end)="url\(#([^)]+)\)"/.exec(lineOf(svg))?.[1] ?? '';
  const edge: Fields = type === 'class' ? { kind: 'inheritance' } : {};

  it('takes a colour, with its ends', async () => {
    const svg = await svgOf(graph(type, {}, { ...edge, color: '#123456' }));
    expect(lineOf(svg)).toMatch(/class="[^"]* ec"[^>]*style="--ec:#123456"/);
    expect(new RegExp(`<marker id="${markOf(svg)}"[^>]*>`).exec(svg)?.[0]).toContain('style="color:#123456"');
  });

  it('takes a width, by name and by number', async () => {
    const plain = await svgOf(graph(type, {}, edge));
    const thick = await svgOf(graph(type, {}, { ...edge, weight: 'thick' }));
    expect(lineOf(thick)).toContain(' ew-thick"');
    expect(markOf(thick)).toBe(markOf(plain));
    const wide = await svgOf(graph(type, {}, { ...edge, weight: 5.6 }));
    expect(strokeOf(lineOf(wide))).toBe(5.6);
    const today = headSize(plain, markOf(plain), 1.4);
    expect(headSize(wide, markOf(wide), 5.6)).toEqual({ w: today.w * 2, h: today.h * 2 });
  });

  it('gives each relation its own ends when their looks differ', async () => {
    const [a, b] = [graph(type, {}, { ...edge, color: 'red' }), graph(type, {}, { ...edge, weight: 9 })];
    expect(markOf(await svgOf(a))).not.toBe(markOf(await svgOf(b)));
  });

  it('says which way it travels', async () => {
    expect(openOf(await svgOf(graph(type, {}, { motion: 'dot', travel: 'both' })), 'oak-edge', 'data-index="0"')).toContain(' data-motion="dot" data-travel="both"');
  });
});

describe.each(TYPES)('the opacity of a connection of %s', (type) => {
  it('is on its line and inside its texts, never on the groups the preset uses', async () => {
    const svg = await svgOf(graph(type, {}, { opacity: 0.3 }));
    expect(lineOf(svg)).toContain(' opacity="0.3"');
    for (const group of svg.match(/<g class="oak-(?:edge|elabel|ecard|eend)"[^>]*>/g) ?? []) expect(group).not.toContain('opacity');
    expect(after(svg, openOf(svg, 'oak-elabel', 'data-index="0"'))).toMatch(/^<g class="oak-own" opacity="0\.3">/);
    if (type === 'class') expect(after(svg, openOf(svg, 'oak-ecard', 'data-index="0"'))).toMatch(/^<g class="oak-own" opacity="0\.3">/);
  });
});

it('fades the texts at the ends of a connection', async () => {
  const svg = await svgOf({ type: 'flow', nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ from: 'a', to: 'b', fromCard: '1', opacity: 0.3 }] });
  expect(after(svg, openOf(svg, 'oak-eend', 'data-index="0"'))).toMatch(/^<g class="oak-own" opacity="0\.3">/);
});

describe('a line wider than the tip of its head', () => {
  const ends = (d: string): [number, number][] => [...d.matchAll(/[ML]([-\d.]+) ([-\d.]+)/g)].map((m): [number, number] => [Number(m[1]), Number(m[2])]);
  const pathsOf = (svg: string): string[] => [...after(svg, openOf(svg, 'oak-edge', 'data-index="0"')).matchAll(/<path\b[^>]* d="([^"]+)"/g)].slice(0, 2).map((m) => m[1] ?? '');
  /** What the drawn line stops short of the whole one, at its end. */
  const shortBy = (svg: string): number => {
    const [seen, whole] = pathsOf(svg).map((d): [number, number] => ends(d).at(-1) ?? [0, 0]);
    return seen && whole ? Math.hypot(whole[0] - seen[0], whole[1] - seen[1]) : 0;
  };
  const right = (edge: Fields, box: Fields = {}, x = 400): Promise<string> =>
    svgOf({ type: 'flow', direction: 'right', nodes: [{ id: 'a' }, { id: 'b', ...box }], edges: [{ from: 'a', to: 'b', ...edge }], positions: { a: { x: 0, y: 0 }, b: { x, y: 0 } } });

  it('stops under the head, and the head still reaches the box', async () => {
    const svg = await right({ weight: 24, color: 'red' });
    expect(shortBy(svg)).toBeCloseTo(32.4, 5);
    const id = /--em:url\(#([^)]+)\)/.exec(lineOf(svg))?.[1] ?? '';
    const marker = new RegExp(`<marker id="${id}"[^>]*>`).exec(svg)?.[0] ?? '';
    const [refX, size] = ['refX', 'markerWidth'].map((name) => Number(new RegExp(`${name}="([-\\d.]+)"`).exec(marker)?.[1]));
    expect(((10 - (refX ?? 0)) / 10) * (size ?? 0) * 24).toBeCloseTo(32.4, 0);
  });

  it('is whole with the widths of today and with thin numbers', async () => {
    for (const weight of ['thick', 1, 2] as const) expect(shortBy(await right({ weight }))).toBe(0);
  });

  it('is whole when it has no head', async () => {
    expect(shortBy(await right({ weight: 24, end: 'none' }))).toBe(0);
  });

  it('leaves the head outside a wide border', async () => {
    expect(shortBy(await right({}, { weight: 24 }))).toBeCloseTo(12, 5);
    expect(shortBy(await right({}, { weight: 'thick' }))).toBe(0);
  });

  it('keeps a stretch of a short line', async () => {
    const svg = await right({ weight: 24, kind: 'both' }, {}, 150);
    const [first, last] = ends(pathsOf(svg)[0] ?? '');
    expect((last?.[0] ?? 0) - (first?.[0] ?? 0)).toBeGreaterThan(0);
  });

  it.each(RELATIONS)('stops under the head of a relation of %s', async (type) => {
    const plain = graph(type, {}, type === 'class' ? { kind: 'inheritance' } : {});
    expect(shortBy(await svgOf(plain))).toBe(0);
    const svg = await svgOf(graph(type, {}, { ...(type === 'class' ? { kind: 'dependency' } : { toCard: 'many' }), weight: 9 }));
    const id = /marker-end="url\(#([^)]+)\)"/.exec(lineOf(svg))?.[1] ?? '';
    expect(shortBy(svg)).toBeGreaterThan(0);
    expect(svg).toContain(`<marker id="${id}"`);
  });
});

describe('free shapes', () => {
  const shapeSvg = (shape: Fields): Promise<string> => svgOf({ type: 'flow', nodes: [{ id: 'n' }], edges: [], shapes: [{ id: 's', kind: 'rect', x: 0, y: 200, ...shape }] });
  const ARROW = { kind: 'arrow', x2: 200, y2: 200, text: 'va' };
  const shapeOpen = (svg: string): string => openOf(svg, 'oak-shape', 'data-id="s"');
  const arrowLine = (svg: string): string => /<path class="sh-body"[^>]*>/.exec(svg)?.[0] ?? '';

  it.each([['thin', 1], ['normal', 1.5], ['thick', 2.5]] as const)('keep the widths of today by name: %s', async (weight, px) => {
    expect(shapeOpen(await shapeSvg({ weight }))).toContain(`sh-w-${weight}"`);
    expect(arrowLine(await shapeSvg({ ...ARROW, weight }))).toContain(` stroke-width="${px}"`);
  });

  it('take a width by number', async () => {
    const open = shapeOpen(await shapeSvg({ weight: 5.6, color: '#123456' }));
    expect(open).toMatch(/class="oak-shape sh-rect sh-w-n sh-wide"/);
    expect(open).toMatch(/style="--sh:#123456;[^"]*--sw:5\.6;--sd:8\.4 11\.2"/);
    expect(shapeOpen(await shapeSvg({ weight: 5, line: 'dotted' }))).toContain('--sd:0.1 10');
    expect(shapeOpen(await shapeSvg({ weight: 2 }))).toMatch(/sh-w-n"[^>]* style="--sw:2"/);
  });

  it('give an arrow its width and a head to match', async () => {
    const plain = await shapeSvg(ARROW);
    const svg = await shapeSvg({ ...ARROW, weight: 5.6, line: 'dashed' });
    const markOf = (s: string): string => /marker-end="url\(#([^)]+)\)"/.exec(arrowLine(s))?.[1] ?? '';
    expect(strokeOf(arrowLine(svg))).toBe(5.6);
    expect(headSize(svg, markOf(svg), 5.6).w).toBeCloseTo(headSize(plain, markOf(plain), 1.5).w * 2, 5);
    expect(markOf(svg)).not.toBe(markOf(plain));
    expect(arrowLine(svg)).toContain('stroke-dasharray="8.4 11.2"');
  });

  it('fade inside their group, and an arrow in its line and its text', async () => {
    const svg = await shapeSvg({ opacity: 0.5, shadow: 'soft' });
    expect(shapeOpen(svg)).not.toContain('opacity');
    expect(after(svg, shapeOpen(svg))).toMatch(/^<g class="oak-own" opacity="0\.5"><g class="oak-shadow-soft">/);
    const arrow = await shapeSvg({ ...ARROW, opacity: 0.5 });
    expect(shapeOpen(arrow)).not.toContain('opacity');
    expect(arrowLine(arrow)).toContain(' opacity="0.5"');
    expect(after(arrow, openOf(arrow, 'oak-arrow-label', ''))).toMatch(/^<g class="oak-own" opacity="0\.5">/);
    expect(arrow.match(/oak-own/g)).toHaveLength(1);
  });

  it('write nothing for what is not set', async () => {
    for (const shape of [{}, ARROW]) expect(shapeOpen(await shapeSvg(shape)) + arrowLine(await shapeSvg(shape))).not.toMatch(/opacity|sh-w|--s[wd]|data-travel/);
  });

  it('say which way an arrow travels', async () => {
    expect(shapeOpen(await shapeSvg({ ...ARROW, motion: 'dashes', speed: 'slow', travel: 'back' }))).toContain(' data-motion="dashes" data-speed="slow" data-travel="back"');
  });
});

describe('one element drawn alone', () => {
  it('has the border and the opacity of the whole drawing', () => {
    const doc = resolveLook({
      type: 'flow',
      nodes: [{ id: 'a', weight: 5, line: 'dashed', opacity: 0.5 }],
      positions: { a: { x: 0, y: 0 } },
      shapes: [{ id: 's', kind: 'rect', x: 0, y: 0, opacity: 0.5 }],
    });
    const drawn = drawNodeAlone(doc, 'a');
    expect(drawn?.markup).toMatch(/^<g class="oak-own" opacity="0\.5"><g style="--nw:5;--nd:7\.5 10">/);
    expect(drawShapeAlone(doc, 's')?.markup).toMatch(/^<g class="oak-own" opacity="0\.5">/);
  });

  it('reads only values that can be drawn', () => {
    expect(readFlowNode({ id: 'a', weight: 5.6, line: 'dotted', opacity: 0.2 })).toMatchObject({ weight: 5.6, line: 'dotted', opacity: 0.2 });
    const bad = readFlowNode({ id: 'a', weight: 99, line: 'wavy', opacity: 7, shadow: 'soft' });
    expect(bad).toMatchObject({ shadow: 'soft' });
    expect([bad.weight, bad.line, bad.opacity]).toEqual([undefined, undefined, undefined]);
  });
});
