import { describe, expect, it } from 'vitest';
import { ARCH_KINDS, CLASS_KINDS, ER_KINDS, FLOW_KINDS, FREE_SHAPE_KINDS, STATE_KINDS } from 'oak-format/engine/model/kinds.js';
import { resolveLook } from 'oak-format/engine/model/look/resolve.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { readDiagram } from 'oak-format/engine/read-diagram.js';
import { renderDiagram } from 'oak-format/engine/render/index.js';
import { drawNodeAlone, drawShapeAlone } from './nodes/index.js';

/* The shadow, the gradient and the corners of format 2 on every kind of box. */

const ROWS: JsonObject[] = [{ name: 'id', type: 'int', key: 'pk' }, { name: 'nombre', type: 'text' }];
const BOXES: Record<string, { kinds: readonly string[]; doc: (nodes: JsonObject[]) => JsonObject }> = {
  flow: { kinds: FLOW_KINDS, doc: (nodes) => ({ type: 'flow', nodes, edges: [] }) },
  architecture: { kinds: ARCH_KINDS, doc: (nodes) => ({ type: 'architecture', nodes: nodes.map((n) => ({ title: 'Cobros', ...n })), edges: [] }) },
  er: { kinds: ER_KINDS, doc: (nodes) => ({ type: 'er', entities: nodes.map((n) => (n.kind === 'entity' || n.kind === 'view' ? { ...n, columns: ROWS } : n)), relations: [] }) },
  class: { kinds: CLASS_KINDS, doc: (nodes) => ({ type: 'class', classes: nodes, relations: [] }) },
  state: { kinds: STATE_KINDS, doc: (nodes) => ({ type: 'state', states: nodes, transitions: [] }) },
};
const EACH = Object.entries(BOXES).flatMap(([type, { kinds }]) => kinds.map((kind): [string, string] => [type, kind]));

const LOOK: JsonObject = { fill: '#0b4f59', fillTo: '#1fa3c0', fillAngle: 45, radius: 24, shadowColor: '#c33c00', shadowX: 0, shadowY: 0, shadowBlur: 20, shadowOpacity: 0.5 };
const SHADOW = 'oak-sh-c33c00-0-0-20-0_5';
const GRADIENT = 'oak-g-0b4f59-1fa3c0-45';

const docWith = (type: string, node: JsonObject): JsonObject => ({ format: 2, ...BOXES[type]?.doc([{ id: 'a', ...node }]), positions: { a: { x: 0, y: 0 } } });
const drawn = async (doc: JsonObject): Promise<{ svg: string; width: number; height: number }> => renderDiagram(readDiagram(doc).spec);
const svgOf = async (type: string, node: JsonObject): Promise<string> => (await drawn(docWith(type, node))).svg;
const openOf = (svg: string): string => /<g class="oak-node" data-id="a"[^>]*>/.exec(svg)?.[0] ?? '';
const count = (svg: string, what: string): number => svg.split(what).length - 1;
const uses = (svg: string): Set<string> => new Set([...svg.matchAll(/url\(#([^)]+)\)/g)].map((m) => m[1] ?? ''));

describe.each(EACH)('a box of %s of kind %s', (type, kind) => {
  it('draws its shadow and its gradient, each with its definition in the group', async () => {
    const svg = await svgOf(type, { kind, ...LOOK });
    expect(count(svg, `<filter id="${SHADOW}"`)).toBe(1);
    expect(svg).toContain(`<g class="oak-cast" style="filter:url(#${SHADOW})">`);
    const painted = /class="[^"]*\boak-bf\b/.test(svg);
    expect(count(svg, `<linearGradient id="${GRADIENT}"`)).toBe(painted ? 1 : 0);
    if (!painted) expect(openOf(svg)).not.toContain('data-ink');
    expect(svg).not.toMatch(/NaN|undefined/);
  });

  it('leaves no mark in the file without them', async () => {
    const plain = await svgOf(type, { kind });
    expect(plain).not.toMatch(/oak-cast|linearGradient|oak-sh-|oak-g-|--nf|data-ink/);
    const { format: _format, ...old } = docWith(type, { kind });
    expect((await drawn(old)).svg).toBe(plain.replace(' data-format="2"', ''));
  });

  it('is the same alone as in the whole drawing', async () => {
    const doc = docWith(type, { kind, ...LOOK });
    const alone = drawNodeAlone(resolveLook(doc), 'a');
    const inner = alone?.markup.replace(/^(<g class="oak-shadow-soft">.*?<\/g>)<g style="[^"]*"(?: data-ink="\w+")?>(.*)<\/g><\/g>$/s, '$1$2</g>');
    const svg = await svgOf(type, { kind, ...LOOK });
    if (openOf(svg).includes('--nf')) expect(alone?.markup).toContain('--nf:url(');
    expect(svg.replace(/<title>[^<]*<\/title>/, '')).toContain(inner);
  });
});

describe('the gradient of a box', () => {
  it('goes only on the head of a table and of a class', async () => {
    for (const [type, kind] of [['er', 'entity'], ['class', 'class']] as const) {
      const svg = await svgOf(type, { kind, ...LOOK, ...(type === 'class' ? { attributes: ['+ id: int'] } : {}) });
      expect([...svg.matchAll(/class="([^"]*\boak-bf\b[^"]*)"/g)].map((m) => m[1])).toEqual([expect.stringMatching(/head/)]);
      expect(openOf(svg)).not.toContain('data-ink');
      expect(svg).toMatch(/style="fill:#ffffff[^"]*">a</);
    }
  });

  it('starts at the colour that the theme gives to the body', async () => {
    expect([...uses(await svgOf('flow', { fillTo: '#ffd9a8' }))]).toEqual(['oak-g-surface-ffd9a8-90']);
    expect([...uses(await svgOf('architecture', { variant: 'dark', fillTo: '#000000' }))]).toContain('oak-g-blue-000000-90');
    expect([...uses(await svgOf('architecture', { variant: 'soft', fillTo: '#ffd9a8' }))]).toContain('oak-g-soft-ffd9a8-90');
  });

  it('sets the tone of its text by the average, and leaves the text under a figure alone', async () => {
    expect(openOf(await svgOf('flow', { fill: '#000000', fillTo: '#0b4f59' }))).toContain('data-ink="light"');
    expect(openOf(await svgOf('flow', { fill: '#0b4f59', fillTo: '#ffffff' }))).toContain('data-ink="dark"');
    expect(openOf(await svgOf('class', { kind: 'actor', fill: '#000000', fillTo: '#0b4f59' }))).not.toContain('data-ink');
  });

  it('lets a figure keep the marks on it', async () => {
    const svg = await svgOf('state', { kind: 'end', fillTo: '#7b2ff7' });
    for (const [, cls = ''] of svg.matchAll(/class="(oak-solid[^"]*)"/g)) expect(cls).not.toContain('oak-bf');
  });
});

describe('the corners of a box', () => {
  const bodyRx = (svg: string): number => Number(/<rect class="[^"]*"[^>]* rx="([\d.]+)"/.exec(svg.replace(/<g class="oak-cast.*?<\/g>/s, ''))?.[1]);

  it('are as round as it says, up to half its short side', async () => {
    expect(bodyRx(await svgOf('flow', { radius: 0, w: 200, h: 80 }))).toBe(0);
    expect(bodyRx(await svgOf('flow', { radius: 17, w: 200, h: 80 }))).toBe(17);
    expect(bodyRx(await svgOf('flow', { radius: 64, w: 200, h: 80 }))).toBe(40);
    expect(bodyRx(await svgOf('architecture', { radius: 17 }))).toBe(17);
  });

  it('leave the rows of a table and of a class inside', async () => {
    const at = async (type: string, node: JsonObject): Promise<number[]> => [...(await svgOf(type, { ...node, radius: 64, w: 260, h: 200 })).matchAll(/<rect class="[^"]*frame[^"]*"[^>]* rx="([\d.]+)"/g)].map((m) => Number(m[1]));
    for (const found of [await at('er', { kind: 'entity' }), await at('class', { kind: 'class', attributes: ['+ id: int'] })]) {
      expect(found.length).toBeGreaterThan(0);
      for (const rx of found) expect(rx).toBeLessThanOrEqual(24);
    }
  });

  it('are ignored where the figure is not a rectangle, and by a box with depth', async () => {
    const bare = (svg: string): string => svg.replace(' data-format="2"', '');
    for (const [type, node] of [['flow', { kind: 'decision' }], ['flow', { kind: 'data' }], ['state', { kind: 'choice' }], ['architecture', { box3d: true }]] as const) {
      expect(bare(await svgOf(type, { ...node, radius: 30 })), type).toBe(bare(await svgOf(type, node)));
    }
  });
});

describe('the frame of the drawing', () => {
  it.each(Object.keys(BOXES))('grows with a shadow with its own values in %s', async (type) => {
    const plain = await drawn(docWith(type, {}));
    const halo = await drawn(docWith(type, { shadowColor: 'red', shadowX: 0, shadowY: 0, shadowBlur: 64, shadowOpacity: 1 }));
    expect(halo.width).toBeGreaterThanOrEqual(plain.width + 96);
    expect(halo.height).toBeGreaterThanOrEqual(plain.height + 96);
    const none = await drawn(docWith(type, { shadow: 'none', shadowBlur: 64 }));
    expect([none.width, none.height]).toEqual([plain.width, plain.height]);
  });
});

describe('a free shape', () => {
  const kinds = FREE_SHAPE_KINDS.filter((kind) => kind !== 'arrow' && kind !== 'icon');
  const docOf = (shape: JsonObject): JsonObject => ({ type: 'flow', format: 2, nodes: [{ id: 'n' }], edges: [], shapes: [{ id: 's', x: 0, y: 200, width: 120, height: 80, ...shape }] });

  it.each(kinds)('of kind %s draws its shadow, the same alone', async (kind) => {
    // Only a chart has its own fields, and they came with `format 3`.
    const isChart = kind === 'chart';
    const own: JsonObject = isChart ? { chart: 'bar', data: { from: 'd', by: 'x' } } : { text: 'Nota' };
    const file: JsonObject = isChart ? { format: 3, datasets: { d: { columns: [{ name: 'x', type: 'text' }], rows: [['a']] } } } : {};
    const doc: JsonObject = { ...docOf({ kind, ...own, fill: true, radius: 24, shadowColor: 'teal', shadowX: 5, shadowBlur: 12 }), ...file };
    const { svg } = await drawn(doc);
    expect(count(svg, '<filter id="oak-sh-0b4f59-5-2-12-soft"')).toBe(1);
    // `drawShapeAlone` does not draw charts yet.
    if (!isChart) expect(svg).toContain(drawShapeAlone(resolveLook(doc), 's')?.markup);
    expect(svg).not.toMatch(/NaN|undefined/);
  });

  it('rounds its corners when it is a rectangle', async () => {
    const shapeOf = async (shape: JsonObject): Promise<string> => /<g class="oak-shape.*$/s.exec((await drawn(docOf(shape))).svg)?.[0] ?? '';
    expect(await shapeOf({ kind: 'rect', radius: 24 })).toContain('rx="24"');
    expect(await shapeOf({ kind: 'ellipse', radius: 24 })).toBe(await shapeOf({ kind: 'ellipse' }));
  });
});

describe('several drawings in one page', () => {
  it('never use one id for two contents', async () => {
    const found = new Map<string, string>();
    const looks: JsonObject[] = [LOOK, { ...LOOK, fillAngle: 46 }, { ...LOOK, shadowOpacity: 0.55 }, { fillTo: '#1fa3c0', shadowX: 5 }, { fillTo: '#1fa3c0', shadowX: -5, shadow: 'deep' }, { fill: '#ffffff', fillTo: '#1fa3c0', shadowX: 5, shadow: 'deep' }];
    for (const type of Object.keys(BOXES)) {
      for (const look of looks) {
        const svg = await svgOf(type, look);
        for (const [def, , id = ''] of svg.matchAll(/<(filter|linearGradient) id="([^"]+)".*?<\/\1>/g)) {
          expect(found.get(id) ?? def).toBe(def);
          found.set(id, def);
        }
      }
    }
    expect(found.size).toBeGreaterThanOrEqual(10);
  });

  it('carry the names of the person in no id and in no style', async () => {
    const doc: JsonObject = { ...docWith('flow', { class: 'mi-clase', fillTo: 'marca-secreta', shadowColor: 'marca-secreta' }), colors: { 'marca-secreta': '#C33C00' }, styles: { '.mi-clase': { order: 1, radius: 9 } } };
    const { svg } = await drawn(doc);
    expect(svg).toContain('oak-g-surface-c33c00-90');
    expect(svg).not.toMatch(/secreta|mi-clase/);
  });
});
