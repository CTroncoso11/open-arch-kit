import { describe, expect, it, vi } from 'vitest';
import type { Box, JsonObject } from '../model/index.js';
import { commandRunner } from './boxes.js';

const CTX = { now: '2026-12-31T10:00:00.000Z', author: { name: 'Agent', agent: true } };
const NODES = ['a', 'b', 'c'].map((id) => ({ id, label: id }));
const FLOW: JsonObject = { type: 'flow', nodes: NODES, edges: [], shapes: [{ id: 's', kind: 'rect', x: 0, y: 0, w: 40, h: 40 }] };

/** Draws the boxes where the file has them, else in a row. */
function placeOf(file: JsonObject): Record<string, Box> {
  const saved = file.positions as Record<string, { x: number; y: number }> | undefined;
  return Object.fromEntries(NODES.map(({ id }, i) => [id, { x: saved?.[id]?.x ?? i * 200, y: saved?.[id]?.y ?? i * 10, w: 160, h: 56 }]));
}

const setup = () => {
  const draw = vi.fn(async (file: JsonObject, _page: string | undefined) => placeOf(file));
  return { draw, run: commandRunner(draw) };
};

const align = { name: 'align', args: { ids: ['a', 'b'], mode: 'top' } };

describe('commandRunner', () => {
  it('does not draw for a command that is refused or does not read the boxes', async () => {
    const { draw, run } = setup();
    expect((await run(FLOW, { name: 'align', args: { ids: ['a'], mode: 'top' } }, CTX)).refused).toBeTruthy();
    expect((await run(FLOW, { name: 'set_text', args: { id: 'a', text: 'New' } }, CTX)).doc).toBeDefined();
    expect((await run(FLOW, { name: 'nudge', args: { ids: ['s'], dx: 5, dy: 5 } }, CTX)).doc).toBeDefined();
    expect(draw).not.toHaveBeenCalled();
  });

  it('draws once for the same file, and again as soon as it is another one', async () => {
    const { draw, run } = setup();
    const first = await run(FLOW, align, CTX);
    await run(FLOW, align, CTX);
    expect(draw).toHaveBeenCalledTimes(1);
    const moved = await run(first.doc ?? {}, { name: 'move', args: { moves: [{ id: 'a', x: 900, y: 400 }] } }, CTX);
    const last = await run(moved.doc ?? {}, { name: 'align', args: { ids: ['a', 'b'], mode: 'bottom' } }, CTX);
    expect(draw.mock.calls.at(-1)?.[0]).toBe(moved.doc);
    expect(last.doc?.positions).toMatchObject({ b: { y: 400 } });
  });

  it('draws again for the same content in another object, and for another page', async () => {
    const { draw, run } = setup();
    await run(FLOW, align, CTX);
    await run(structuredClone(FLOW), align, CTX);
    expect(draw).toHaveBeenCalledTimes(2);
    const file: JsonObject = { type: 'pages', pages: ['p', 'q'].map((id) => ({ id, name: id, diagram: FLOW })) };
    for (const page of ['p', 'q', 'q']) await run(file, { ...align, page }, CTX);
    expect(draw.mock.calls.slice(2).map(([, page]) => page)).toEqual(['p', 'q']);
  });

  it('gives the error of a drawing that fails, and tries again the next time', async () => {
    const { draw, run } = setup();
    draw.mockRejectedValueOnce(new Error('cannot draw'));
    await expect(run(FLOW, align, CTX)).rejects.toThrow('cannot draw');
    expect((await run(FLOW, align, CTX)).doc).toBeDefined();
  });

  it('keeps the drawn boxes apart from those of who drew them', async () => {
    const boxes = placeOf(FLOW);
    const run = commandRunner(async () => boxes);
    const before = await run(FLOW, align, CTX);
    if (boxes.a) boxes.a.y = 5000;
    expect(await run(FLOW, align, CTX)).toEqual(before);
  });
});
