import { describe, expect, it } from 'vitest';
import { parseOak } from 'oak-format/engine/dsl/index.js';
import { boxesFromSvg } from 'oak-format/engine/render/boxes.js';
import type { Box, JsonObject } from 'oak-format/engine/model/model.js';
import { findNode } from 'oak-format/engine/model/ops.js';
import { readDiagram } from 'oak-format/engine/read-diagram.js';
import { renderDiagram } from 'oak-format/engine/render/index.js';
import { runCommand } from '../commands/index.js';
import type { CommandCtx } from '../commands/types.js';
import { RESIZE_HANDLES } from '../model/edit/resize.js';

const ctx = (boxes: Record<string, Box>): CommandCtx => ({ boxes, now: new Date(0).toISOString(), author: { name: 'Ana', agent: false } });

/** The box of a node in the file, without what its look scales. */
async function boxOf(doc: JsonObject, id: string): Promise<Box> {
  const { svg } = await renderDiagram(readDiagram(doc).spec, { editor: true });
  const m = new RegExp(`data-id="${id}"[^>]*?data-x="([-\\d.]+)" data-y="([-\\d.]+)" data-w="([\\d.]+)" data-h="([\\d.]+)"`).exec(svg);
  if (!m) throw new Error(`${id} is not drawn`);
  const [x = 0, y = 0, w = 0, h = 0] = m.slice(1).map(Number);
  return { x, y, w, h };
}

const DOCS: Record<string, string> = {
  flow: 'flow right\na "Una tarea con un nombre bastante largo" @ 0,0\nb "Dos" @ 400,0\na -> b\n',
  architecture: 'architecture right format 5\nstyle .big [scale: 1.12, rotate: -4, figure: tag]\na "Cola" [icon: stream, class: big] @ 0,0\nb "Datos" @ 400,0\na -> b\n',
  state: 'state right\nstate a "Pagado" [entry: "avisa al cliente"] @ 0,0\nstate b "Dos" @ 400,0\na -> b\n',
};

describe('a node made smaller than its text', () => {
  it.each(Object.entries(DOCS))('stops where the drawing does, and the file keeps that size in %s', async (_type, text) => {
    const doc = parseOak(text).data as JsonObject;
    const start = await boxOf(doc, 'a');
    const { svg } = await renderDiagram(readDiagram(doc).spec, { editor: true });
    const boxes = Object.fromEntries(Object.entries(boxesFromSvg(svg).nodes));
    for (const handle of RESIZE_HANDLES) {
      for (const keepRatio of [true, false]) {
        const pointer = { x: start.x + start.w / 2, y: start.y + start.h / 2 };
        const out = runCommand(doc, { name: 'resize', args: { ids: ['a'], handle, ...pointer, keepRatio, start } }, ctx(boxes));
        expect(out.refused).toBeUndefined();
        const next = out.doc ?? doc;
        const { w = start.w, h = start.h } = (findNode(next, 'a') ?? {}) as { w?: number; h?: number };
        const drawn = await boxOf(next, 'a');
        expect({ w: drawn.w, h: drawn.h }, `${handle} ${keepRatio}`).toEqual({ w, h });
      }
    }
  });

  it('does it in a mind map too', () => {
    const doc: JsonObject = { type: 'mindmap', root: { label: 'Centro', children: [{ label: 'Una rama con texto' }] } };
    const start = { x: 0, y: 0, w: 160, h: 32 };
    const out = runCommand(doc, { name: 'resize', args: { ids: ['root.children.0'], handle: 'se', x: 5, y: 5, start } }, ctx({}));
    const child = ((out.doc?.root as JsonObject).children as JsonObject[])[0];
    expect(Number(child?.w)).toBeGreaterThan(40);
    expect(Number(child?.h)).toBeGreaterThan(20);
  });
});
