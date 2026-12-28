import { describe, expect, it } from 'vitest';
import { runCommand, type CommandCtx } from '../commands/index.js';
import { parseOak, toOak } from 'oak-format/engine/dsl/index.js';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import { quickAddAny } from './edit/quick-add.js';
import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import { findShape, shapesOf } from 'oak-format/engine/model/shapes.js';

const FLOW: JsonObject = {
  type: 'flow',
  nodes: [
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
  ],
  edges: [{ from: 'a', to: 'b' }],
  positions: { a: { x: 0, y: 0 }, b: { x: 300, y: 0 } },
  shapes: [
    { id: 'estrella', kind: 'star', x: 0, y: 200, width: 80, height: 80 },
    { id: 'nube', kind: 'cloud', x: 300, y: 200, width: 120, height: 80 },
  ],
};
const GANTT: JsonObject = {
  type: 'gantt',
  sections: [{ title: 'S', tasks: [{ id: 't', name: 'T', start: '2026-01-01', end: '2026-01-05' }] }],
  shapes: [
    { id: 'x', kind: 'rect', x: 0, y: 300, width: 80, height: 40 },
    { id: 'y', kind: 'ellipse', x: 300, y: 300, width: 80, height: 40 },
  ],
};
const CTX: CommandCtx = { boxes: { a: { x: 0, y: 0, w: 100, h: 50 }, b: { x: 300, y: 0, w: 100, h: 50 } }, now: '2026-12-22T10:00:00Z', author: { name: 'Ana', agent: false }, icons: undefined };

const run = (doc: JsonObject, name: string, args: object): JsonObject => {
  const r = runCommand(doc, { name, args }, CTX);
  if (r.refused !== undefined || !r.doc) throw new Error(r.refused ?? 'sin cambios');
  return r.doc;
};
const refusal = (doc: JsonObject, name: string, args: object): string | undefined => runCommand(doc, { name, args }, CTX).refused;
const arrows = (doc: JsonObject): JsonObject[] => shapesOf(doc).filter((s) => s.kind === 'arrow');

async function ends(doc: JsonObject, id = 'flecha'): Promise<number[]> {
  const { svg } = await renderDiagram(parseDiagram(doc));
  const v = new RegExp(`data-id="${id}"[^>]*data-ends="([^"]*)"`).exec(svg)?.[1];
  return (v ?? '').split(',').map(Number);
}

describe('arrows tied to elements', () => {
  it('connect joins a node with a free shape, and two free shapes, with an arrow tied to both', () => {
    expect(arrows(run(FLOW, 'connect', { from: 'a', to: 'estrella', label: 'usa' }))).toMatchObject([{ id: 'flecha', from: 'a', to: 'estrella', route: 'ortho', text: 'usa' }]);
    expect(arrows(run(FLOW, 'connect', { from: 'estrella', to: 'nube' }))).toMatchObject([{ from: 'estrella', to: 'nube' }]);
  });

  it('works in the diagrams that have no connections of their own', () => {
    const doc = run(GANTT, 'connect', { from: 'x', to: 'y' });
    expect(arrows(doc)).toMatchObject([{ from: 'x', to: 'y' }]);
    expect(arrows(run(GANTT, 'connect', { from: 'x', to: 't' }))).toMatchObject([{ from: 'x', to: 't' }]);
    expect(refusal(GANTT, 'connect', { from: 't', to: 't' })).toMatch(/no aplica a diagramas gantt/);
  });

  it('refuses what cannot be joined', () => {
    const doc = run(FLOW, 'connect', { from: 'estrella', to: 'nube' });
    expect(refusal(doc, 'connect', { from: 'estrella', to: 'nube' })).toBeDefined();
    expect(refusal(doc, 'connect', { from: 'estrella', to: 'estrella' })).toBeDefined();
    expect(refusal(doc, 'connect', { from: 'estrella', to: 'flecha' })).toMatch(/es una flecha/);
    expect(refusal(doc, 'connect', { from: 'estrella', to: 'nadie' })).toMatch(/No existe/);
  });

  it('draws the ends on the sides of the elements and follows them', async () => {
    const doc = run(FLOW, 'connect', { from: 'estrella', to: 'nube' });
    expect(await ends(doc)).toEqual([80, 240, 300, 240]);
    const moved = { ...doc, shapes: shapesOf(doc).map((s) => (s.id === 'nube' ? { ...s, x: 500 } : s)) };
    expect(await ends(moved)).toEqual([80, 240, 500, 240]);
    const node = run(FLOW, 'connect', { from: 'a', to: 'estrella' });
    const [x = 0, y = 0, x2 = 0, y2 = 0] = await ends(node);
    expect([x2, y2]).toEqual([40, 200]);
    expect(x).toBeGreaterThan(0);
    expect(y).toBeGreaterThan(20);
  });

  it('joins a task of a gantt, and exports without the data the editor needs', async () => {
    const doc = run(GANTT, 'connect', { from: 'x', to: 't' });
    const spec = parseDiagram(doc);
    const editor = await renderDiagram(spec, { editor: true });
    expect(editor.svg).toContain('<metadata class="oak-arrows">');
    expect((await renderDiagram(spec)).svg).not.toContain('oak-arrows');
    expect(await ends(doc)).not.toContain(NaN);
  });

  it('an end whose element is not there stays at its own point', async () => {
    const doc: JsonObject = { ...FLOW, shapes: [{ id: 'flecha', kind: 'arrow', x: 10, y: 400, x2: 90, y2: 400, from: 'nadie' }] };
    expect(await ends(doc)).toEqual([10, 400, 90, 400]);
  });

  it('goes away with its element and follows its new id', () => {
    const doc = run(run(FLOW, 'connect', { from: 'a', to: 'estrella' }), 'connect', { from: 'estrella', to: 'nube' });
    expect(arrows(run(doc, 'delete', { ids: ['a'] }))).toMatchObject([{ from: 'estrella', to: 'nube' }]);
    expect(arrows(run(doc, 'delete', { ids: ['estrella'] }))).toEqual([]);
    expect(arrows(run(doc, 'rename', { id: 'a', to: 'alfa' }))[0]).toMatchObject({ from: 'alfa', to: 'estrella' });
  });

  it('is copied with the elements it joins, tied to the copies', () => {
    const doc = run(FLOW, 'connect', { from: 'a', to: 'estrella' });
    const copy = arrows(run(doc, 'duplicate', { ids: ['a', 'estrella'] }));
    expect(copy).toHaveLength(2);
    expect(copy[1]).toMatchObject({ from: 'a-2', to: 'estrella-2' });
  });

  it('is written in .oak and read back the same', () => {
    const doc = run(FLOW, 'connect', { from: 'a', to: 'estrella' });
    const text = toOak(doc);
    expect(text).toMatch(/shape flecha arrow \[from: a, to: estrella, route: ortho\]/);
    const { data } = parseOak(text);
    expect(isObject(data) && findShape(data, 'flecha')).toEqual(findShape(doc, 'flecha'));
  });
});

describe('what comes next, from any element', () => {
  const at = { x: 600, y: 240 };
  it('repeats a free shape at its size and ties it', () => {
    const r = quickAddAny(FLOW, 'nube', at, CTX.boxes);
    expect(r?.made).toBe('shape');
    expect(r && findShape(r.doc, r.id)).toMatchObject({ kind: 'cloud', x: 540, y: 200, width: 120, height: 80 });
    expect(r && arrows(r.doc)).toMatchObject([{ from: 'nube', to: r?.id }]);
  });

  it('adds a node after a free shape, and a free shape after a node', () => {
    const node = quickAddAny(FLOW, 'nube', at, CTX.boxes, { type: 'flow', shape: 'decision' }, 'Sigue');
    expect(node?.made).toBe('node');
    expect(node && arrows(node.doc)).toMatchObject([{ from: 'nube', to: 'sigue' }]);
    const free = quickAddAny(FLOW, 'a', at, CTX.boxes, { type: 'shape', id: 'gen-star' });
    expect(free?.made).toBe('shape');
    expect(free && arrows(free.doc)).toMatchObject([{ from: 'a', to: free?.id }]);
  });

  it('between nodes it is still a connection of the diagram', () => {
    const r = quickAddAny(FLOW, 'a', at, CTX.boxes, { type: 'flow', shape: 'action' });
    expect(r?.doc.edges).toHaveLength(2);
    expect(r && arrows(r.doc)).toEqual([]);
  });

  it('works in a diagram without connections', () => {
    const r = quickAddAny(GANTT, 'x', at, {});
    expect(r && arrows(r.doc)).toMatchObject([{ from: 'x', to: r?.id }]);
  });
});
