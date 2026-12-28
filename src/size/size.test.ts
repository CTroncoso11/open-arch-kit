import { describe, expect, it } from 'vitest';
import { CATALOG, catalogFor } from 'oak-format/engine/model/catalog.js';
import { GRAPHS } from 'oak-format/engine/model/graph.js';
import { DRAW_LANGS } from 'oak-format/engine/model/kinds.js';
import type { JsonObject, VisualKind } from 'oak-format/engine/model/model.js';
import { resolveLook } from 'oak-format/engine/model/look/resolve.js';
import { addItem } from 'oak-format/engine/model/ops.js';
import { shapeKind } from 'oak-format/engine/model/shapes.js';
import { boxesFromSvg } from 'oak-format/engine/render/boxes.js';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import { itemSize, nodeSize, shapeSize } from './index.js';

const LONG = 'A rather long description that has to be broken into several lines';
const KINDS = Object.keys(GRAPHS) as VisualKind[];
const EDGES: Record<VisualKind, string> = { flow: 'edges', architecture: 'edges', er: 'relations', class: 'relations', state: 'transitions' };
const VARIANTS: JsonObject[] = [
  {},
  { label: LONG, title: LONG },
  { w: 300, h: 160 },
  { w: 40, h: 30 },
  { status: 'exist' },
  { status: 'open', font: 'hand', fontSize: 20 },
  { font: 'mono', fontSize: 9 },
];
const SHAPE_VARIANTS: JsonObject[] = [{}, { text: LONG }, { width: 240, height: 130 }, { text: 'Hi', font: 'hand', fontSize: 18 }];
const RICH: Record<VisualKind, JsonObject[]> = {
  flow: [{ tech: 'db' }, { label: 'Pay', sub: 'by card', icon: 'mail', status: 'exist' }],
  architecture: [{ tech: 'db' }, { tech: 'gcp.cloudrun', box3d: true, lines: [LONG, 'two'], status: 'open' }, { title: 'Narrow', width: 90, stereotype: 'service' }],
  er: [{ columns: [{ name: 'id', type: 'uuid', key: 'pk' }, { name: 'email', type: 'varchar(255)', nullable: true, note: LONG }] }],
  class: [{ attributes: ['+id: UUID', 'name: string$'], methods: ['-total(tax: number): Money*'], stereotype: 'entity' }],
  state: [{ label: 'Paid', entry: LONG, do: 'wait', exit: 'free the stock' }],
};

const docWith = (kind: VisualKind, node: JsonObject, more: JsonObject = {}): JsonObject => ({ type: kind, [GRAPHS[kind].nodes]: [node], [EDGES[kind]]: [], ...more });

async function drawnSize(doc: JsonObject, id: string): Promise<{ w: number; h: number } | undefined> {
  const { svg } = await renderDiagram(parseDiagram(doc));
  const m = new RegExp(`data-id="${id}"[^>]*data-w="([\\d.]+)" data-h="([\\d.]+)"`).exec(svg);
  return m ? { w: Number(m[1]), h: Number(m[2]) } : undefined;
}

describe('the size known before drawing is the size of the drawing', () => {
  it.each(KINDS)('for every %s element of the catalogue, whatever it says', async (kind) => {
    let checked = 0;
    for (const entry of catalogFor(kind)) {
      const made = GRAPHS[kind].place(entry.item, new Set());
      if (made?.into !== 'node' || made.pin !== made.obj.id) continue;
      for (const variant of [...VARIANTS, ...RICH[kind]]) {
        for (const lang of DRAW_LANGS) {
          const node = { ...made.obj, ...variant };
          const doc = docWith(kind, node, { lang, direction: lang === 'en' ? 'down' : 'right', positions: { [made.pin]: { x: 0, y: 0 } } });
          if (kind !== 'architecture') delete node.title;
          expect(nodeSize(resolveLook(doc), made.pin), `${entry.id} ${lang} ${JSON.stringify(variant)}`).toEqual(await drawnSize(doc, made.pin));
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(20);
  });

  it('for a bar that grows with its transitions', async () => {
    const fork = { id: 'f', kind: 'fork' };
    const others = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
    const doc: JsonObject = { type: 'state', states: [fork, ...others], transitions: others.map(({ id }) => ({ from: 'f', to: id })) };
    expect(nodeSize(resolveLook(doc), 'f')).toEqual(await drawnSize(doc, 'f'));
  });

  it('for every free shape', async () => {
    for (const entry of CATALOG.filter((e) => e.kind === 'free')) {
      const fields = entry.create?.fields;
      if (!fields || shapeKind(fields) === 'arrow') continue;
      for (const variant of SHAPE_VARIANTS) {
        const shape: JsonObject = { ...fields, ...variant, id: 's', x: 400, y: 0 };
        const doc: JsonObject = { type: 'flow', nodes: [{ id: 'n' }], edges: [], shapes: [shape] };
        expect(shapeSize(shapeKind(shape), shape), `${entry.id} ${JSON.stringify(variant)}`).toEqual(await drawnSize(doc, 's'));
      }
    }
  });
});

describe('a new element', () => {
  it.each(KINDS)('is drawn where it was put in a %s diagram, centred as near as the grid allows', async (kind) => {
    const at = { x: 600, y: 400 };
    for (const entry of catalogFor(kind)) {
      const base = docWith(kind, { id: 'first', ...(kind === 'architecture' ? { title: 'First' } : {}) }, { positions: { first: { x: 0, y: 0 } } });
      const size = itemSize(base, entry.item);
      if (!size) continue;
      const { doc, selection } = addItem(base, entry.item, at, { kind: 'root' });
      const id = selection.kind === 'node' ? (selection.ids[0] ?? '') : '';
      const { svg } = await renderDiagram(parseDiagram(doc), { editor: true });
      const box = boxesFromSvg(svg).nodes[id];
      expect(box, entry.id).toBeDefined();
      expect(Math.abs((box?.x ?? 0) + (box?.w ?? 0) / 2 - at.x), entry.id).toBeLessThanOrEqual(4.1);
      expect(Math.abs((box?.y ?? 0) + (box?.h ?? 0) / 2 - at.y), entry.id).toBeLessThanOrEqual(4.1);
    }
  });
});