import { describe, expect, it } from 'vitest';
import { getAt, shapeDefaultSize, type Box, type JsonObject } from '../model/index.js';
import { runCommand } from './run.js';
import type { CommandCtx, CommandResult } from './types.js';

const CTX: CommandCtx = { boxes: {}, now: '2026-12-19T10:00:00.000Z', author: { name: 'Agente', agent: true } };
const ctx = (boxes: Record<string, Box>): CommandCtx => ({ ...CTX, boxes });

const FLOW: JsonObject = {
  type: 'flow',
  nodes: [
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B', kind: 'decision' },
    { id: 'c', label: 'C', kind: 'start' },
  ],
  edges: [{ from: 'a', to: 'b' }],
  lanes: [{ id: 'l1', title: 'Carril', nodes: ['a', 'b', 'c'] }],
  shapes: [
    { id: 'box', kind: 'rect', x: 50, y: 60, width: 300, height: 200 },
    { id: 'arrow', kind: 'arrow', x: 0, y: 0, x2: 80, y2: 20 },
  ],
  comments: [{ id: 'cm', x: 0, y: 0, text: 'hola' }],
};

const FLOW_BOXES: Record<string, Box> = {
  a: { x: 0, y: 0, w: 120, h: 50 },
  b: { x: 200, y: 0, w: 90, h: 46 },
  c: { x: 0, y: 100, w: 16, h: 16 },
  box: { x: 50, y: 60, w: 300, h: 200 },
  arrow: { x: 0, y: 0, w: 80, h: 20 },
};

const ARCH: JsonObject = {
  type: 'architecture',
  nodes: [{ id: 'sys', title: 'Sistema', kind: 'system', width: 240, w: 200, h: 110 }],
  zones: [{ id: 'z', title: 'Zona', kind: 'gcp', nodes: [] }],
  edges: [],
};

const STATE: JsonObject = {
  type: 'state',
  states: [
    { id: 's', label: 'S', note: 'una nota' },
    { id: 'comp', label: 'Compuesto', states: [{ id: 'inner', label: 'Interno' }] },
  ],
  transitions: [],
};

const MIND: JsonObject = {
  type: 'mindmap',
  root: { label: 'Raíz', children: [{ label: 'Hijo' }] },
};

const MIND_BOXES: Record<string, Box> = {
  root: { x: 0, y: 0, w: 120, h: 40 },
  'root.children.0': { x: 200, y: 0, w: 100, h: 32 },
};

const run = (doc: JsonObject, args: unknown, boxes: Record<string, Box> = {}): CommandResult =>
  runCommand(doc, { name: 'resize', args }, ctx(boxes));

function changed(r: CommandResult): JsonObject {
  if (r.refused !== undefined) throw new Error(r.refused);
  if (!r.doc) throw new Error(`sin cambios: ${r.summary}`);
  return r.doc;
}

describe('resize command', () => {
  it('resizes a node by handle, pins the view and selects it', () => {
    const r = run(FLOW, { ids: ['a'], handle: 'e', x: 300, y: 999 }, FLOW_BOXES);
    const doc = changed(r);
    expect(getAt(doc, 'nodes.0')).toEqual({ id: 'a', label: 'A', w: 300, h: 50 });
    expect(getAt(doc, 'positions.a')).toEqual({ x: 0, y: 0 });
    expect(getAt(doc, 'positions.b')).toEqual({ x: 200, y: 0 });
    expect(getAt(doc, 'positions.c')).toEqual({ x: 0, y: 100 });
    expect(r.touched).toEqual(['a']);
    expect(r.selection).toEqual({ kind: 'node', ids: ['a'] });
    expect(r.summary).toBe('redimensiona a');
  });

  it('keeps the corner ratio by default and frees it with keepRatio: false', () => {
    const ratio = changed(run(FLOW, { ids: ['b'], handle: 'se', x: 380, y: 115 }, FLOW_BOXES));
    expect(getAt(ratio, 'nodes.1')).toEqual({ id: 'b', label: 'B', kind: 'decision', w: 225, h: 115 });
    const free = changed(run(FLOW, { ids: ['b'], handle: 'se', x: 380, y: 115, keepRatio: false }, FLOW_BOXES));
    expect(getAt(free, 'nodes.1')).toEqual({ id: 'b', label: 'B', kind: 'decision', w: 180, h: 115 });
  });

  it('resizes by w/h keeping the top-left and the missing axis, and follows the ratio when asked', () => {
    const doc = changed(run(FLOW, { ids: ['a'], w: 260 }, FLOW_BOXES));
    expect(getAt(doc, 'nodes.0')).toEqual({ id: 'a', label: 'A', w: 260, h: 50 });
    expect(getAt(doc, 'positions.a')).toEqual({ x: 0, y: 0 });
    const ratio = changed(run(FLOW, { ids: ['a'], w: 240, keepRatio: true }, FLOW_BOXES));
    expect(getAt(ratio, 'nodes.0')).toEqual({ id: 'a', label: 'A', w: 240, h: 100 });
    const both = changed(run(FLOW, { ids: ['a'], w: 240, h: 60, keepRatio: true }, FLOW_BOXES));
    expect(getAt(both, 'nodes.0')).toEqual({ id: 'a', label: 'A', w: 240, h: 60 });
  });

  it('follows the turned axes of a turned element by handle, and keeps its saved corner by w/h', () => {
    const turned: JsonObject = { ...FLOW, nodes: [{ id: 'a', label: 'A', rotate: 90 }] };
    // Its right side is drawn at the bottom, at y 85: 40 more down is 40 more of width.
    const by = changed(run(turned, { ids: ['a'], handle: 'e', x: 60, y: 125 }, FLOW_BOXES));
    expect(getAt(by, 'nodes.0')).toMatchObject({ w: 160, h: 50, rotate: 90 });
    expect(getAt(by, 'positions.a')).toEqual({ x: -20, y: 20 });
    const sized = changed(run(turned, { ids: ['a'], w: 160 }, FLOW_BOXES));
    expect(getAt(sized, 'nodes.0')).toMatchObject({ w: 160, rotate: 90 });
    expect(getAt(sized, 'positions.a')).toEqual({ x: 0, y: 0 });
  });

  it('resizes several elements in one result document', () => {
    const r = run(FLOW, { ids: ['a', 'b'], w: 200 }, FLOW_BOXES);
    const doc = changed(r);
    expect(getAt(doc, 'nodes.0')).toMatchObject({ w: 200, h: 50 });
    expect(getAt(doc, 'nodes.1')).toMatchObject({ w: 200, h: 46 });
    expect(r.touched).toEqual(['a', 'b']);
    expect(r.selection).toEqual({ kind: 'node', ids: ['a', 'b'] });
  });

  it('stops at what the text needs, forces fixed aspect and drops the legacy width', () => {
    expect(getAt(changed(run(FLOW, { ids: ['a'], w: 1, h: 1 }, { ...FLOW_BOXES, a: { x: 0, y: 0, w: 300, h: 200 } })), 'nodes.0')).toMatchObject({ w: 120, h: 60 });
    const circle = changed(run(FLOW, { ids: ['c'], w: 32 }, FLOW_BOXES));
    expect(getAt(circle, 'nodes.2')).toEqual({ id: 'c', label: 'C', kind: 'start', w: 32, h: 32 });
    const arch = changed(run(ARCH, { ids: ['sys'], w: 300 }, { sys: { x: 10, y: 20, w: 200, h: 110 } }));
    expect(getAt(arch, 'nodes.0')).toEqual({ id: 'sys', title: 'Sistema', kind: 'system', w: 300, h: 110 });
    expect(getAt(arch, 'positions.sys')).toEqual({ x: 10, y: 20 });
    expect(run(FLOW, { ids: ['a'], w: 5000 }, FLOW_BOXES).refused).toMatch(/^resize: w:/);
  });

  it('uses the current override when no box is known in w/h mode', () => {
    const doc: JsonObject = { type: 'flow', nodes: [{ id: 'n', label: 'N', w: 180, h: 90 }], edges: [] };
    const next = changed(run(doc, { ids: ['n'], w: 200, keepRatio: true }));
    expect(getAt(next, 'nodes.0')).toEqual({ id: 'n', label: 'N', w: 200, h: 100 });
    expect(getAt(next, 'positions.n')).toEqual({ x: 0, y: 0 });
  });

  it('resizes and resets free shapes; arrows are refused on resize and reset keeps the corner', () => {
    const resized = run(FLOW, { ids: ['box'], handle: 'e', x: 250, y: 0 }, FLOW_BOXES);
    expect(getAt(changed(resized), 'shapes.0')).toEqual({ id: 'box', kind: 'rect', x: 50, y: 60, width: 200, height: 200 });
    expect(resized.selection).toEqual({ kind: 'shape', ids: ['box'] });
    const sized = changed(run(FLOW, { ids: ['box'], w: 240 }, FLOW_BOXES));
    expect(getAt(sized, 'shapes.0')).toEqual({ id: 'box', kind: 'rect', x: 50, y: 60, width: 240, height: 200 });
    expect(getAt(changed(run(FLOW, { ids: ['box'], w: 1, h: 1 }, FLOW_BOXES)), 'shapes.0')).toMatchObject({ width: 8, height: 8 });
    expect(run(FLOW, { ids: ['arrow'], handle: 'e', x: 50, y: 10 }, FLOW_BOXES).refused).toMatch(/las flechas se editan moviendo sus extremos/);
    expect(run(FLOW, { ids: ['arrow'], w: 120 }, FLOW_BOXES).refused).toMatch(/las flechas se editan moviendo sus extremos/);
    const reset = run(FLOW, { ids: ['box'], reset: true });
    expect(getAt(changed(reset), 'shapes.0')).toEqual({ id: 'box', kind: 'rect', x: 50, y: 60, width: shapeDefaultSize('rect').w, height: shapeDefaultSize('rect').h });
    expect(reset.touched).toEqual(['box']);
    const arrowReset = changed(run(FLOW, { ids: ['arrow'], reset: true }));
    expect(getAt(arrowReset, 'shapes.1')).toEqual({ id: 'arrow', kind: 'arrow', x: 0, y: 0, x2: shapeDefaultSize('arrow').w, y2: 0 });
  });

  it('resets node overrides without touching positions', () => {
    const doc: JsonObject = {
      type: 'flow',
      nodes: [{ id: 'a', label: 'A', w: 300, h: 80, width: 120 }],
      edges: [],
      positions: { a: { x: 4, y: 5 } },
    };
    const r = run(doc, { ids: ['a'], reset: true });
    expect(getAt(changed(r), 'nodes.0')).toEqual({ id: 'a', label: 'A' });
    expect(getAt(changed(r), 'positions')).toEqual({ a: { x: 4, y: 5 } });
    expect(r.selection).toEqual({ kind: 'node', ids: ['a'] });
  });

  it('resizes and resets mind map nodes by path without positions', () => {
    const r = run(MIND, { ids: ['root'], handle: 'e', x: 300, y: 0 }, MIND_BOXES);
    const doc = changed(r);
    expect(getAt(doc, 'root')).toEqual({ label: 'Raíz', w: 300, h: 40, children: [{ label: 'Hijo' }] });
    expect(doc.positions).toBeUndefined();
    expect(r.touched).toEqual(['root']);
    expect(r.selection).toEqual({ kind: 'node', ids: ['root'] });
    const child = changed(run(MIND, { ids: ['root.children.0'], w: 180 }, MIND_BOXES));
    expect(getAt(child, 'root.children.0')).toEqual({ label: 'Hijo', w: 180, h: 32 });
    const reset = changed(run(doc, { ids: ['root'], reset: true }));
    expect(getAt(reset, 'root.w')).toBeUndefined();
    expect(getAt(reset, 'root.h')).toBeUndefined();
  });

  it('refuses missing boxes in handle mode', () => {
    expect(run(FLOW, { ids: ['a'], handle: 'e', x: 10, y: 10 }).refused).toBe('resize: falta la caja de a; ábrelo en el editor.');
    expect(run(MIND, { ids: ['root'], handle: 'e', x: 10, y: 10 }).refused).toBe('resize: falta la caja de root; ábrelo en el editor.');
  });

  it('uses an explicit start box instead of ctx.boxes and validates it', () => {
    const r = run(FLOW, { ids: ['a'], handle: 'e', x: 210, y: 20, start: { x: 10, y: 20, w: 100, h: 50 } }, FLOW_BOXES);
    const doc = changed(r);
    expect(getAt(doc, 'nodes.0')).toEqual({ id: 'a', label: 'A', w: 200, h: 50 });
    expect(getAt(doc, 'positions.a')).toEqual({ x: 10, y: 20 });
    const sized = changed(run(FLOW, { ids: ['a'], w: 240, start: { x: 5, y: 6, w: 100, h: 50 } }));
    expect(getAt(sized, 'positions.a')).toEqual({ x: 5, y: 6 });
    expect(run(FLOW, { ids: ['a'], handle: 'e', x: 10, y: 10, start: { x: 0, y: 0, w: -1, h: 10 } }).refused).toMatch(/^resize: start/);
    expect(run(FLOW, { ids: ['a'], handle: 'e', x: 10, y: 10, start: { x: 0, y: 0, w: 10 } }).refused).toMatch(/^resize: start/);
    expect(run(FLOW, { ids: ['a', 'b'], w: 100, start: { x: 0, y: 0, w: 10, h: 10 } }).refused).toBe('resize: start requiere exactamente un id.');
  });

  it('refuses w and h together for a fixed-aspect node', () => {
    const r = run(FLOW, { ids: ['c'], w: 32, h: 20 }, FLOW_BOXES);
    expect(r.refused).toBe('resize: "c" tiene proporción fija: no indiques w y h a la vez; usa solo uno.');
    expect(r.doc).toBeUndefined();
    expect(run(FLOW, { ids: ['c'], w: 32, h: 32, keepRatio: false }, FLOW_BOXES).refused).toMatch(/proporción fija/);
    expect(getAt(changed(run(FLOW, { ids: ['c'], h: 32 }, FLOW_BOXES)), 'nodes.2')).toEqual({ id: 'c', label: 'C', kind: 'start', w: 32, h: 32 });
  });

  it('refuses containers, notes, edges, comments and other parts', () => {
    expect(run(ARCH, { ids: ['z'], reset: true }).refused).toMatch(/se ajusta a su contenido/);
    expect(run(ARCH, { ids: ['z'], reset: true }).refused).toMatch(/no se redimensiona/);
    expect(run(FLOW, { ids: ['l1'], reset: true }).refused).toMatch(/se ajusta a su contenido/);
    expect(run(STATE, { ids: ['comp'], reset: true }).refused).toMatch(/se ajusta a su contenido/);
    expect(run(STATE, { ids: ['s__note'], reset: true }).refused).toMatch(/se ajusta a su contenido/);
    expect(run(FLOW, { ids: ['a->b'], reset: true }).refused).toMatch(/no se redimensiona/);
    expect(run(FLOW, { ids: ['cm'], reset: true }).refused).toMatch(/no se redimensiona/);
    const seq: JsonObject = { type: 'sequence', participants: [{ id: 'x' }, { id: 'y' }], steps: [{ from: 'x', to: 'y' }] };
    expect(run(seq, { ids: ['steps.0'], reset: true }).refused).toMatch(/no se redimensiona/);
    expect(run(FLOW, { ids: ['nada'], reset: true }).refused).toMatch(/^resize: No existe el elemento/);
  });

  it('requires exactly one mode', () => {
    const cases: unknown[] = [
      { ids: ['a'] },
      { ids: ['a'], handle: 'e', x: 10 },
      { ids: ['a'], handle: 'e', x: 10, y: 20, w: 50 },
      { ids: ['a', 'b'], handle: 'e', x: 10, y: 20 },
      { ids: ['a'], reset: true, w: 50 },
      { ids: ['a'], x: 10, y: 20 },
    ];
    for (const args of cases) expect(run(FLOW, args, FLOW_BOXES).refused, JSON.stringify(args)).toMatch(/^resize: /);
  });
});

describe('a piece that the layout places', () => {
  const SEQ: JsonObject = { type: 'sequence', participants: [{ id: 'a' }, { id: 'b' }], steps: [{ from: 'a', to: 'b' }] };
  const boxes: Record<string, Box> = { 'participants.0': { x: 100, y: 20, w: 100, h: 40 } };
  const grown = (args: JsonObject, doc = SEQ): JsonObject => getAt(run(doc, { ids: ['participants.0'], ...args }, boxes).doc ?? {}, 'participants.0') as JsonObject;

  it('grows with its look, and the corner across from the hand stays', () => {
    const corner = grown({ handle: 'se', x: 250, y: 80 });
    expect(corner).toEqual({ id: 'a', scale: 1.5, shiftX: 25, shiftY: 10 });
    const again = grown({ handle: 'se', x: 200, y: 60 }, { ...SEQ, participants: [corner, { id: 'b' }] });
    expect(again).toEqual({ id: 'a' });
  });

  it('takes a width, keeps between its limits and goes back to its size', () => {
    expect(grown({ w: 200 })).toMatchObject({ scale: 2 });
    expect(grown({ w: 2000 })).toMatchObject({ scale: 4 });
    expect(grown({ reset: true }, { ...SEQ, participants: [{ id: 'a', scale: 2 }, { id: 'b' }] })).toEqual({ id: 'a' });
  });

  it('refuses a message, and a piece that nobody has drawn', () => {
    expect(run(SEQ, { ids: ['steps.0'], w: 50 }, boxes).refused).toMatch(/no se redimensiona/);
    expect(run(SEQ, { ids: ['participants.1'], w: 50 }, boxes).refused).toMatch(/participants.1/);
  });
});
