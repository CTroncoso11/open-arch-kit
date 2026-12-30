import { describe, expect, it } from 'vitest';
import { getAt, type JsonObject } from '../model/index.js';
import { parseDiagram } from 'oak-format/engine/render/index.js';
import { rotateCommand } from './rotate.js';
import { runCommand } from './run.js';
import type { CommandCtx, CommandResult } from './types.js';

const CTX: CommandCtx = { boxes: {}, now: '2026-12-19T10:00:00.000Z', author: { name: 'Agente', agent: true } };
const run = (doc: JsonObject, args: JsonObject, name = 'rotate'): CommandResult => runCommand(doc, { name, args }, CTX);

const FLOW: JsonObject = {
  type: 'flow',
  nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B', rotate: 350 }],
  edges: [{ from: 'a', to: 'b' }],
  lanes: [{ id: 'l1', title: 'Carril', nodes: ['a', 'b'] }],
  positions: { a: { x: 10, y: 20 } },
  shapes: [
    { id: 'box', kind: 'rect', x: 50, y: 60, width: 300, height: 200, rotate: 15 },
    { id: 'arrow', kind: 'arrow', x: 0, y: 0, x2: 80, y2: 20 },
  ],
};

function changed(result: CommandResult): JsonObject {
  expect(result.refused).toBeUndefined();
  if (!result.doc) throw new Error('no doc');
  expect(() => parseDiagram(result.doc)).not.toThrow();
  return result.doc;
}

describe('rotate', () => {
  it('sets one angle on nodes and shapes and leaves positions and sizes alone', () => {
    const result = run(FLOW, { ids: ['a', 'box'], angle: -30 });
    const doc = changed(result);
    expect(getAt(doc, 'nodes.0.rotate')).toBe(330);
    expect(getAt(doc, 'shapes.0')).toEqual({ id: 'box', kind: 'rect', x: 50, y: 60, width: 300, height: 200, rotate: 330 });
    expect(doc.positions).toEqual(FLOW.positions);
    expect(result.touched).toEqual(['a', 'box']);
  });

  it('adds degrees to the turn each one has', () => {
    const doc = changed(run(FLOW, { ids: ['a', 'b', 'box'], by: 20 }));
    expect([getAt(doc, 'nodes.0.rotate'), getAt(doc, 'nodes.1.rotate'), getAt(doc, 'shapes.0.rotate')]).toEqual([20, 10, 35]);
  });

  it('drops the field when the turn ends in 0', () => {
    expect(getAt(changed(run(FLOW, { ids: ['b'], by: 10 })), 'nodes.1')).toEqual({ id: 'b', label: 'B' });
    expect(getAt(changed(run(FLOW, { ids: ['box'], angle: 720 })), 'shapes.0.rotate')).toBeUndefined();
    expect(run(FLOW, { ids: ['a'], angle: 0 }).touched).toEqual([]);
  });

  it.each<[string, JsonObject, string]>([
    ['architecture', { type: 'architecture', nodes: [{ id: 'x', title: 'X' }], edges: [] }, 'nodes.0.rotate'],
    ['er', { type: 'er', entities: [{ id: 'x' }], relations: [] }, 'entities.0.rotate'],
    ['class', { type: 'class', classes: [{ id: 'x' }], relations: [] }, 'classes.0.rotate'],
    ['state', { type: 'state', states: [{ id: 'x' }], transitions: [] }, 'states.0.rotate'],
  ])('turns the nodes of %s', (_type, doc, path) => {
    expect(getAt(changed(run(doc, { ids: ['x'], angle: 45 })), path)).toBe(45);
  });

  it.each<[string, JsonObject, string]>([
    ['sequence', { type: 'sequence', participants: [{ id: 'x' }, { id: 'y' }], steps: [{ from: 'x', to: 'y' }] }, 'participants.0'],
    ['mindmap', { type: 'mindmap', root: { label: 'X' } }, 'root'],
  ])('turns the pieces of %s', (_type, doc, path) => {
    const result = run(doc, { ids: [path], angle: 45 });
    changed(result);
    expect(getAt(result.doc ?? {}, `${path}.rotate`)).toBe(45);
    expect(getAt(runCommand(result.doc ?? {}, { name: 'rotate', args: { ids: [path], by: -45 } }, CTX).doc ?? {}, `${path}.rotate`)).toBeUndefined();
  });

  it('does not turn a message: it goes from one participant to another', () => {
    const doc: JsonObject = { type: 'sequence', participants: [{ id: 'x' }, { id: 'y' }], steps: [{ from: 'x', to: 'y' }] };
    expect(run(doc, { ids: ['steps.0'], angle: 45 }).refused).toMatch(/^rotate: .*solo se giran/);
  });

  it('keeps the rest of a drawing laid out by itself where it is', () => {
    const doc: JsonObject = { type: 'flow', nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ from: 'a', to: 'b' }] };
    const boxes = { a: { x: 10, y: 20, w: 120, h: 40 }, b: { x: 186, y: 10, w: 120, h: 40 } };
    const turned = changed(runCommand(doc, { name: 'rotate', args: { ids: ['b'], angle: 45 } }, { ...CTX, boxes }));
    expect(turned.positions).toEqual({ a: { x: 10, y: 20 }, b: { x: 186, y: 10 } });
    expect(rotateCommand.needs).toEqual({ boxes: true });
  });

  it('holds the locked nodes, says so and turns the rest', () => {
    const doc: JsonObject = { ...FLOW, positions: { a: { x: 10, y: 20, locked: true }, b: { x: 200, y: 20 } } };
    const result = run(doc, { ids: ['a', 'b'], angle: 90 });
    expect(getAt(changed(result), 'nodes')).toEqual([{ id: 'a', label: 'A' }, { id: 'b', label: 'B', rotate: 90 }]);
    expect(result.touched).toEqual(['b']);
    expect(result.summary).toMatch(/a/);
    expect(run(doc, { ids: ['a'], angle: 90 }).doc).toBeUndefined();
  });

  it('asks for one of angle and by', () => {
    expect(run(FLOW, { ids: ['a'] }).refused).toMatch(/solo uno/);
    expect(run(FLOW, { ids: ['a'], angle: 1, by: 1 }).refused).toMatch(/solo uno/);
  });

  it('refuses what does not turn, and changes nothing', () => {
    for (const id of ['arrow', 'l1', 'a->b']) expect(run(FLOW, { ids: ['a', id], angle: 5 }).refused, id).toMatch(/solo se giran/);
    const arch: JsonObject = { type: 'architecture', nodes: [{ id: 'n', title: 'N' }], zones: [{ id: 'z', title: 'Z', nodes: ['n'] }], edges: [] };
    expect(run(arch, { ids: ['z'], angle: 5 }).refused).toMatch(/^rotate: z: solo se giran/);
    const state: JsonObject = { type: 'state', states: [{ id: 'comp', states: [{ id: 'in' }] }], transitions: [] };
    expect(run(state, { ids: ['comp'], angle: 5 }).refused).toMatch(/solo se giran/);
    expect(run(FLOW, { ids: ['nadie'], angle: 5 }).refused).toMatch(/nadie/);
  });

  it('is where set_fields sends whoever tries to write it, and style writes it too', () => {
    expect(run(FLOW, { ids: ['a'], fields: { rotate: 5 } }, 'set_fields').instead).toEqual(['rotate']);
    expect(run(FLOW, { ids: ['a'], rotate: 5 }, 'style').doc?.nodes).toContainEqual(expect.objectContaining({ id: 'a', rotate: 5 }));
  });
});
