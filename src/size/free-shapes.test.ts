import { describe, expect, it } from 'vitest';
import { runCommand } from '../commands/index.js';
import { CATALOG } from 'oak-format/engine/model/catalog.js';
import { quickAddAny, shapeLikeSize } from '../model/edit/quick-add.js';
import { resizeNode } from '../model/edit/resize.js';
import { NODE_SIDE_MAX } from 'oak-format/engine/model/kinds.js';
import type { Box, JsonObject } from 'oak-format/engine/model/model.js';
import { entryShapeSize, findShape, shapeBox, shapeKind, shapesOf } from 'oak-format/engine/model/shapes.js';

const ENTRIES = CATALOG.filter((e) => e.create?.into === 'shape' && !['arrow', 'icon'].includes(shapeKind(e.create.fields)));
const EMPTY: JsonObject = { type: 'flow', nodes: [{ id: 'n' }], edges: [] };
const CTX = { boxes: {}, now: '2026-01-01T00:00:00Z', author: { name: 'Ana', agent: false } };

function run(doc: JsonObject, name: string, args: JsonObject): JsonObject {
  const out = runCommand(doc, { name, args }, CTX);
  if (!out.doc) throw new Error(out.summary);
  return out.doc;
}

const overlap = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('a free shape without a size of its own', () => {
  it('has the box of its drawing, the one the palette centres on the pointer', () => {
    for (const entry of ENTRIES) {
      const shape = shapesOf(run(EMPTY, 'add_node', { shape: entry.id, x: 0, y: 0 }))[0] ?? {};
      expect(shape, entry.id).not.toHaveProperty('width');
      const { w, h } = shapeBox(shape);
      expect({ w, h }, entry.id).toEqual(entryShapeSize(EMPTY, entry));
    }
  });

  it('gives a copy as big as itself with its "+", also without a size', () => {
    for (const entry of ENTRIES) {
      const doc = run(EMPTY, 'add_node', { shape: entry.id, id: 's', x: 0, y: 0 });
      const source = findShape(doc, 's') ?? {};
      const made = quickAddAny(doc, 's', { x: 600, y: 400 }, {});
      const copy = (made && findShape(made.doc, made.id)) ?? {};
      expect(copy, entry.id).not.toHaveProperty('width');
      const { w, h } = shapeBox(copy);
      expect({ w, h }, entry.id).toEqual(entryShapeSize(EMPTY, entry));
      expect(shapeLikeSize(doc, source), entry.id).toEqual({ w, h });
    }
  });

  it('keeps the size the source was given', () => {
    const doc: JsonObject = { ...EMPTY, shapes: [{ id: 's', kind: 'rect', x: 0, y: 0, width: 300, height: 90 }] };
    const made = quickAddAny(doc, 's', { x: 600, y: 400 }, {});
    expect(made && findShape(made.doc, made.id)).toMatchObject({ x: 450, y: 355, width: 300, height: 90 });
  });

  it('does not land on the one before when an agent adds several', () => {
    for (const entry of ENTRIES) {
      let doc = EMPTY;
      for (let i = 0; i < 3; i++) doc = run(doc, 'add_node', { shape: entry.id });
      const boxes = shapesOf(doc).map(shapeBox);
      boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => expect(overlap(a, b), entry.id).toBe(false)));
    }
  });

  it('keeps its height when only the width is asked for', () => {
    const doc = run(EMPTY, 'add_node', { shape: 'arr-up', id: 's', x: 0, y: 0 });
    const { h } = shapeBox(findShape(doc, 's') ?? {});
    expect(findShape(run(doc, 'resize', { ids: ['s'], w: 100 }), 's')).toMatchObject({ width: 100, height: h });
  });
});

it('a node never gets a side the document refuses', () => {
  const doc = resizeNode({ ...EMPTY, positions: { n: { x: 0, y: 0 } } }, 'n', { x: 0, y: 0, w: 5000, h: 60 }, {});
  expect(doc.nodes).toMatchObject([{ w: NODE_SIDE_MAX, h: 60 }]);
});
