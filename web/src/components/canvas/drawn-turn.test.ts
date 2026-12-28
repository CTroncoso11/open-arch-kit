import { describe, expect, it } from 'vitest';
import { resolveLook } from 'oak-format/engine/model/look/resolve.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { readDiagram } from 'oak-format/engine/read-diagram.js';
import { boxesFromSvg } from 'oak-format/engine/render/boxes.js';
import { renderDiagram } from 'oak-format/engine/render/index.js';
import { turnsIn } from 'oak-format/engine/render/turned.js';
import { turnFor } from './drawn-turn';

const LOOK: JsonObject = { id: 'a', radius: 30, rotate: 30 };
const DOCS: Record<string, JsonObject> = {
  flow: { nodes: [{ ...LOOK }], edges: [] },
  architecture: { nodes: [{ title: 'A', ...LOOK }], edges: [] },
  er: { entities: [{ ...LOOK, columns: [{ name: 'id', type: 'int' }] }], relations: [] },
  class: { classes: [{ ...LOOK, attributes: ['+ id: int'] }], relations: [] },
  state: { states: [{ ...LOOK }], transitions: [] },
};

describe('the outline of a box with round corners', () => {
  it.each(Object.keys(DOCS))('is the one that the drawing of %s uses for its lines', async (type) => {
    const doc: JsonObject = { type, format: 2, ...DOCS[type], positions: { a: { x: 0, y: 0 } } };
    const { svg } = await renderDiagram(readDiagram(doc).spec, { editor: true });
    const box = boxesFromSvg(svg).nodes.a;
    const turn = box && turnFor(resolveLook(doc), 'a', box, 30);
    const sent = turnsIn(svg).a;
    const [seen, drawn] = [turn, sent].map((t) => t?.outline?.flat() ?? []);
    expect(turn?.angle).toBe(sent?.angle);
    expect(drawn?.length).toBeGreaterThan(8);
    expect(seen).toHaveLength(drawn?.length ?? 0);
    // The box of the page is in rounded pixels.
    for (const [i, p] of (seen ?? []).entries()) expect(Math.hypot(p.x - (drawn?.[i]?.x ?? 9), p.y - (drawn?.[i]?.y ?? 9))).toBeLessThan(0.003);
  });
});
