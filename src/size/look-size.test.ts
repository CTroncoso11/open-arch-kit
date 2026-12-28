import { describe, expect, it } from 'vitest';
import { GRAPHS } from 'oak-format/engine/model/graph.js';
import { isObject, type JsonObject, type PaletteItem, type VisualKind } from 'oak-format/engine/model/model.js';
import { definitionsFor } from 'oak-format/engine/model/look/definitions.js';
import { resolveLook, resolvedView, type ResolvedDoc } from 'oak-format/engine/model/look/resolve.js';
import { addItem } from 'oak-format/engine/model/ops.js';
import { freeSize, quickAddAny } from '../model/edit/quick-add.js';
import { findShape, newShapeSize, shapeBox } from 'oak-format/engine/model/shapes.js';
import { catalogEntry } from 'oak-format/engine/model/catalog.js';
import { runCommand } from '../commands/index.js';
import { readDiagram } from 'oak-format/engine/read-diagram.js';
import { boxesFromSvg } from 'oak-format/engine/render/boxes.js';
import { renderDiagram } from 'oak-format/engine/render/index.js';
import { drawNodeAlone, drawShapeAlone } from '../render/nodes/index.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { itemSize, nodeSize } from './index.js';

const KINDS = Object.keys(GRAPHS) as VisualKind[];
const EDGES: Record<VisualKind, string> = { flow: 'edges', architecture: 'edges', er: 'relations', class: 'relations', state: 'transitions' };
const BIG: JsonObject = { node: { order: 1, fontSize: 24 }, shape: { order: 2, fontSize: 24 } };
const TEXT: PaletteItem = { type: 'shape', id: 'gen-text' };

const docOf = (kind: VisualKind, more: JsonObject = {}): JsonObject => ({
  type: kind,
  [GRAPHS[kind].nodes]: [{ id: 'pedidos', [kind === 'architecture' ? 'title' : 'label']: 'Pedidos del cliente' }],
  [EDGES[kind]]: [],
  positions: { pedidos: { x: 0, y: 0 } },
  ...more,
});
const styled = (kind: VisualKind, styles: JsonObject = BIG, more: JsonObject = {}): JsonObject => docOf(kind, { format: 2, styles, ...more });

async function drawn(doc: JsonObject, shared?: Definitions): Promise<string> {
  return (await renderDiagram(readDiagram(doc, shared).spec, { editor: true })).svg;
}
const boxIn = (svg: string, id: string): { w: number; h: number } => {
  const box = boxesFromSvg(svg).nodes[id];
  return { w: box?.w ?? 0, h: box?.h ?? 0 };
};
const shapeIn = (svg: string, id: string): { w: number; h: number } => {
  const m = new RegExp(`data-id="${id}"[^>]*data-w="([\\d.]+)" data-h="([\\d.]+)"`).exec(svg);
  return { w: Number(m?.[1]), h: Number(m?.[2]) };
};

describe('a size read from the resolved document', () => {
  it.each(KINDS)('is that of the drawing when a style changes the text of a %s box', async (kind) => {
    const plain = nodeSize(resolveLook(docOf(kind)), 'pedidos');
    const size = nodeSize(resolveLook(styled(kind)), 'pedidos');
    expect(size?.w).toBeGreaterThan(plain?.w ?? Infinity);
    expect(size).toEqual(boxIn(await drawn(styled(kind)), 'pedidos'));
  });

  it('is that of the drawing with a style that the file shares between its pages', async () => {
    const file: JsonObject = { type: 'pages', format: 2, styles: BIG, pages: [{ id: 'p', name: 'P', diagram: docOf('flow') }] };
    const view = resolvedView(file, 'p');
    expect(view && nodeSize(view, 'pedidos')).toEqual(boxIn(await drawn(docOf('flow'), definitionsFor(file, 'p')), 'pedidos'));
    expect(view && nodeSize(view, 'pedidos')).toEqual(nodeSize(resolveLook(styled('flow')), 'pedidos'));
  });

  it('is found at any depth, and is none for what is not a box', () => {
    const doc: JsonObject = { type: 'architecture', format: 2, styles: BIG, zones: [{ id: 'z', title: 'Z', nodes: [{ id: 'dentro', title: 'Dentro de la zona' }] }], nodes: [], edges: [] };
    expect(nodeSize(resolveLook(doc), 'dentro')?.h).toBeGreaterThan(0);
    expect(nodeSize(resolveLook(doc), 'z')).toBeUndefined();
    expect(nodeSize(resolveLook(doc), 'nadie')).toBeUndefined();
  });
});

describe('the room of a box with round corners', () => {
  const sizeOf = (kind: VisualKind, look: JsonObject): { w: number; h: number } => {
    const doc = docOf(kind, { format: 2 });
    const key = GRAPHS[kind].nodes;
    const [node] = Array.isArray(doc[key]) ? doc[key] : [];
    const size = nodeSize(resolveLook({ ...doc, [key]: [{ ...(isObject(node) ? node : {}), ...look }] }), 'pedidos');
    return { w: size?.w ?? 0, h: size?.h ?? 0 };
  };

  it('grows in architecture so that the icon and the texts stay inside, and is the usual one with the usual corners', () => {
    const icon: JsonObject = { icon: 'cloud', lines: ['Cobra y avisa'] };
    const usual = sizeOf('architecture', icon);
    expect(sizeOf('architecture', { ...icon, radius: 5 })).toEqual(usual);
    expect(sizeOf('architecture', { ...icon, radius: 64 }).w).toBeGreaterThan(usual.w);
    expect(sizeOf('architecture', { ...icon, box3d: true, radius: 64 })).toEqual(sizeOf('architecture', { ...icon, box3d: true }));
  });

  it.each(KINDS)('is that of the drawing in %s', async (kind) => {
    const doc = styled(kind, { node: { order: 1, radius: 40, fillTo: '#ffd9a8', shadowX: 9 } });
    expect(nodeSize(resolveLook(doc), 'pedidos')).toEqual(boxIn(await drawn(doc), 'pedidos'));
  });
});

describe('the size of a new element', () => {
  const item: PaletteItem = { type: 'flow', shape: 'action' };

  it.each(KINDS)('counts the base style of a %s diagram, and it lands centred', async (kind) => {
    const base = styled(kind);
    const own: PaletteItem = kind === 'er' ? { type: 'entity' } : kind === 'class' ? { type: 'class', shape: 'class' } : kind === 'state' ? { type: 'state', shape: 'state' } : kind === 'flow' ? item : { type: 'box' };
    const at = { x: 600, y: 400 };
    const { doc, selection } = addItem(base, own, at, { kind: 'root' });
    const id = selection.kind === 'node' ? (selection.ids[0] ?? '') : '';
    const box = boxesFromSvg(await drawn(doc)).nodes[id];
    expect(itemSize(base, own)).toEqual({ w: box?.w, h: box?.h });
    expect(itemSize(base, own)).not.toEqual(itemSize(docOf(kind), own));
    expect(Math.abs((box?.x ?? 0) + (box?.w ?? 0) / 2 - at.x)).toBeLessThanOrEqual(4.1);
    expect(Math.abs((box?.y ?? 0) + (box?.h ?? 0) / 2 - at.y)).toBeLessThanOrEqual(4.1);
  });

  it('counts the shared styles of its file', () => {
    const shared = definitionsFor({ type: 'pages', format: 2, styles: BIG, pages: [] });
    expect(itemSize(docOf('flow'), item, shared)).toEqual(itemSize(styled('flow'), item));
    expect(freeSize(docOf('flow'), TEXT, shared)).toEqual(freeSize(styled('flow'), TEXT));
    const at = { x: 600, y: 400 };
    const place = (doc: JsonObject, defs?: Definitions): unknown => addItem(doc, item, at, { kind: 'root' }, defs).doc.positions;
    expect(place(docOf('flow'), shared)).toEqual(place(styled('flow')));
    expect(place(docOf('flow'), shared)).not.toEqual(place(docOf('flow')));
  });

  it('leaves the document it returns out of what is remembered', () => {
    const { doc, selection } = addItem(styled('flow'), item, { x: 600, y: 400 }, { kind: 'root' });
    const id = selection.kind === 'node' ? (selection.ids[0] ?? '') : '';
    expect(resolveLook(doc).positions).toEqual(doc.positions);
    expect(nodeSize(resolveLook(doc), id)).toBeDefined();
  });

  it('counts the style of the free shapes', async () => {
    const entry = catalogEntry('gen-text');
    const fields = entry?.create?.fields ?? {};
    const doc = styled('flow', BIG, { shapes: [{ ...fields, id: 's', x: 300, y: 0, text: 'Nota larga' }] });
    const size = newShapeSize(doc, { kind: 'text', fields, text: 'Nota larga' });
    expect(size).toEqual(shapeIn(await drawn(doc), 's'));
    expect(size.h).toBeGreaterThan(newShapeSize(docOf('flow'), { kind: 'text', fields, text: 'Nota larga' }).h);
    const shape = findShape(resolveLook(doc), 's') ?? {};
    expect(shapeBox(shape)).toEqual({ x: 300, y: 0, ...size });
  });

  it('centres a free text made with a "+"', () => {
    const doc = styled('flow');
    const made = quickAddAny(doc, 'pedidos', { x: 500, y: 300 }, {}, TEXT);
    const box = shapeBox(findShape(resolveLook(made?.doc ?? {}), made?.id ?? '') ?? {});
    expect(Math.abs(box.x + box.w / 2 - 500)).toBeLessThanOrEqual(1);
    expect(Math.abs(box.y + box.h / 2 - 300)).toBeLessThanOrEqual(1);
  });
});

describe('the commands measure what is drawn', () => {
  const CTX = { boxes: {}, now: '2026-01-01T00:00:00Z', author: { name: 'Ana', agent: false } };

  it('and edit what is written', () => {
    const doc = styled('flow', { '.grande': { order: 1, fontSize: 24 } }, { nodes: [{ id: 'pedidos', label: 'Pedidos del cliente', class: 'grande' }] });
    const out = runCommand(doc, { name: 'resize', args: { ids: ['pedidos'], w: 400 } }, CTX).doc;
    const size = nodeSize(resolveLook(doc), 'pedidos');
    expect(out?.nodes).toEqual([{ id: 'pedidos', label: 'Pedidos del cliente', class: 'grande', w: 400, h: size?.h }]);
    expect(out).toMatchObject({ format: 2, styles: doc.styles });
  });

  it('also in a free shape', () => {
    const doc = styled('flow', BIG, { shapes: [{ id: 's', kind: 'text', x: 300, y: 0, text: 'Nota' }] });
    const { h } = shapeBox(findShape(resolveLook(doc), 's') ?? {});
    const out = runCommand(doc, { name: 'resize', args: { ids: ['s'], w: 200 } }, CTX).doc;
    expect(findShape(out ?? {}, 's')).toEqual({ id: 's', kind: 'text', x: 300, y: 0, text: 'Nota', width: 200, height: Math.round(h) });
  });
});

describe('an element of the resolved document drawn alone', () => {
  const styles: JsonObject = { '.critico': { order: 1, fill: '#fde8e8', stroke: 'marca', color: 'marca', weight: 3, line: 'dashed' } };
  const doc = (look: JsonObject): JsonObject => ({
    ...styled('flow', styles),
    colors: { marca: '#c33c00' },
    nodes: [{ id: 'pedidos', label: 'Pedidos', ...look }],
    shapes: [{ id: 's', kind: 'rect', x: 300, y: 0, text: 'Nota', ...look }],
  });
  const nodeAt = (d: ResolvedDoc): string | undefined => drawNodeAlone(d, 'pedidos')?.markup;

  it('has the look of its class', async () => {
    const raw = doc({ class: 'critico' });
    expect(nodeAt(resolveLook(raw))).toContain('--nf:#fde8e8;--ns:#c33c00;--nw:3');
    const shape = drawShapeAlone(resolveLook(raw), 's');
    const svg = await drawn(raw);
    expect(svg).toContain(shape?.markup);
    const open = /<g class="oak-shape [^>]*>/.exec(svg)?.[0];
    expect(open).toContain(`class="${shape?.look.cls}"`);
    expect(open).toContain(shape?.look.style);
    expect(shape?.look).toMatchObject({ cls: 'oak-shape sh-rect sh-w-n sh-wide' });
    expect(shape?.markup).toContain('stroke-dasharray');
  });

  it('has its own dash', async () => {
    const raw = doc({ dash: [8, 4, 2, 4] });
    const svg = await drawn(raw);
    expect(nodeAt(resolveLook(raw))).toContain('--nd:8 4 2 4');
    const shape = drawShapeAlone(resolveLook(raw), 's');
    expect(shape?.look).toEqual({ cls: 'oak-shape sh-rect sh-dash', style: '--sd:8 4 2 4' });
    expect(svg).toContain('class="oak-shape sh-rect sh-dash" ');
  });

  it('is there without the look of a style that was deleted', () => {
    expect(nodeAt(resolveLook(doc({ class: 'borrado' })))).toBe(nodeAt(resolveLook(doc({}))));
    expect(drawShapeAlone(resolveLook(doc({ class: 'borrado' })), 's')).toEqual(drawShapeAlone(resolveLook(doc({})), 's'));
  });

  it('is none when the document does not have it', () => {
    expect(drawNodeAlone(resolveLook(doc({})), 's')).toBeUndefined();
    expect(drawShapeAlone(resolveLook(doc({})), 'pedidos')).toBeUndefined();
  });
});
