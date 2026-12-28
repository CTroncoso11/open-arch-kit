import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { toJson } from '../json-value.js';
import { renderBoxes } from '../mcp/boxes.js';
import { parseOak, toOak } from 'oak-format/engine/dsl/index.js';
import { isObject, isPagesDoc, stepsOf, type Box, type JsonObject } from '../model/index.js';
import { motionGraph, motionTimeline } from 'oak-format/engine/motion/index.js';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import { EXAMPLES } from '../test-utils/examples.js';
import { runCommand } from './run.js';
import type { CommandCtx, CommandResult } from './types.js';

const box = (x: number): Box => ({ x, y: 0, w: 100, h: 40 });
const ctxOf = (boxes: Record<string, Box>): CommandCtx => ({ boxes, now: '2026-12-24T10:00:00.000Z', author: { name: 'Agente', agent: true } });
const CTX = ctxOf({ a: box(0), b: box(200), c: box(400) });

const edit = (doc: JsonObject, args: JsonObject, ctx = CTX): CommandResult => runCommand(doc, { name: 'animation_edit', args }, ctx);
const run = (doc: JsonObject, name: string, args: JsonObject): JsonObject => changed(runCommand(doc, { name, args }, CTX));

function changed(result: CommandResult): JsonObject {
  expect(result.refused).toBeUndefined();
  if (!result.doc) throw new Error('no doc');
  expect(() => parseDiagram(result.doc)).not.toThrow();
  return result.doc;
}

const flow = (steps?: JsonObject[]): JsonObject => ({
  type: 'flow',
  nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }, { id: 'c', label: 'C' }],
  edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }],
  ...(steps ? { animate: { preset: 'build', steps } } : {}),
});
const ONE = { ids: ['a'], label: 'Uno' };
const TWO = { ids: ['a', 'b'], edges: [{ from: 'a', to: 'b' }], label: 'Dos', holdMs: 900 };
const THREE = { ids: ['c'] };
const STEPS = flow([ONE, TWO, THREE]);

describe('animation_edit', () => {
  it('sets the preset, the length and the loop, and null takes a field away', () => {
    const set = changed(edit(flow(), { action: 'set', preset: 'walkthrough', durationMs: 4000, loop: false }));
    expect(set.animate).toEqual({ preset: 'walkthrough', durationMs: 4000, loop: false });
    expect(changed(edit(set, { action: 'set', durationMs: null, loop: null })).animate).toEqual({ preset: 'walkthrough' });
    expect(changed(edit({ ...flow(), animate: { preset: 'pulse' } }, { action: 'set', preset: null }))).not.toHaveProperty('animate');
    expect(changed(edit(STEPS, { action: 'set', preset: 'walkthrough' })).animate).toEqual({ preset: 'walkthrough', steps: [ONE, TWO, THREE] });
    expect(edit(flow(), { action: 'set' }).refused).toMatch(/preset, durationMs/);
  });

  it('writes the automatic order as steps', () => {
    expect(changed(edit(flow(), { action: 'auto' })).animate).toEqual({ steps: [{ ids: ['a'] }, { ids: ['b'] }, { ids: ['c'] }] });
    expect(changed(edit(STEPS, { action: 'auto' })).animate).toEqual({ preset: 'build', steps: [{ ids: ['a'] }, { ids: ['b'] }, { ids: ['c'] }] });
    expect(edit({ type: 'flow', nodes: [], edges: [] }, { action: 'auto' }, ctxOf({})).refused).toBeDefined();
  });

  it('adds a step at the end or at a place, with the ends of its connections', () => {
    expect(stepsOf(changed(edit(flow(), { action: 'add_step', ids: ['b', 'b'], label: 'Va', holdMs: 700 })))).toEqual([{ ids: ['b'], label: 'Va', holdMs: 700 }]);
    const added = edit(STEPS, { action: 'add_step', ids: ['b', 'a'], edges: [{ from: 'b', to: 'c' }], at: 1 });
    expect(stepsOf(changed(added))).toEqual([ONE, { ids: ['a', 'b', 'c'], edges: [{ from: 'b', to: 'c' }] }, TWO, THREE]);
    expect(added.touched).toEqual(['a', 'b', 'c']);
  });

  it('changes only what it is given of a step', () => {
    const steps = (args: JsonObject): JsonObject | undefined => stepsOf(changed(edit(STEPS, { action: 'update_step', at: 1, ...args })))[1];
    expect(steps({ label: 'Nuevo' })).toEqual({ ...TWO, label: 'Nuevo' });
    expect(steps({ label: null, holdMs: null })).toEqual({ ids: TWO.ids, edges: TWO.edges });
    expect(steps({ edges: null })).toEqual({ ids: ['a', 'b'], label: 'Dos', holdMs: 900 });
    expect(steps({ ids: ['c'], edges: null })).toEqual({ ids: ['c'], label: 'Dos', holdMs: 900 });
    expect(steps({ edges: [{ from: 'b', to: 'c' }] })).toEqual({ ...TWO, ids: ['a', 'b', 'c'], edges: [{ from: 'b', to: 'c' }] });
    expect(edit(STEPS, { action: 'update_step', at: 1 }).refused).toBeDefined();
    expect(edit(STEPS, { action: 'update_step', at: 2, ids: [] }).refused).toMatch(/elementos, acciones o un texto/);
  });

  it('moves a step to its final place, removes one and clears', () => {
    expect(stepsOf(changed(edit(STEPS, { action: 'move_step', from: 0, to: 2 })))).toEqual([TWO, THREE, ONE]);
    expect(stepsOf(changed(edit(STEPS, { action: 'move_step', from: 2, to: 0 })))).toEqual([THREE, ONE, TWO]);
    expect(stepsOf(changed(edit(STEPS, { action: 'remove_step', at: 1 })))).toEqual([ONE, THREE]);
    expect(changed(edit(STEPS, { action: 'clear' })).animate).toEqual({ preset: 'build' });
    expect(changed(edit(STEPS, { action: 'clear', scope: 'all' }))).not.toHaveProperty('animate');
  });

  it('refuses what does not exist, saying what it was', () => {
    const refusal = (args: JsonObject): string | undefined => edit(STEPS, args).refused;
    expect(refusal({ action: 'add_step', ids: ['nadie'] })).toMatch(/animation_edit: .*nadie/);
    expect(refusal({ action: 'update_step', at: 0, ids: ['nadie'] })).toMatch(/nadie/);
    expect(refusal({ action: 'add_step', edges: [{ from: 'a', to: 'c' }] })).toMatch(/a.*c/);
    expect(refusal({ action: 'add_step', ids: ['a'], at: 9 })).toMatch(/9.*0.*3/);
    expect(refusal({ action: 'add_step' })).toBeDefined();
    expect(refusal({ action: 'remove_step', at: 3 })).toMatch(/3.*0.*2/);
    expect(refusal({ action: 'move_step', from: 0, to: 3 })).toMatch(/3/);
    expect(refusal({ action: 'explode' })).toMatch(/add_step/);
    expect(edit(flow(), { action: 'remove_step', at: 0 }).refused).toBeDefined();
  });

  it('refuses a zone or a free shape: a step shows nodes', () => {
    const doc: JsonObject = { ...flow(), lanes: [{ id: 'l', title: 'L', nodes: ['a'] }], shapes: [{ id: 's', kind: 'rect', x: 0, y: 0 }] };
    for (const id of ['l', 's']) expect(edit(doc, { action: 'add_step', ids: [id] }).refused).toContain(id);
  });

  it('works on the page it is told, and on the first one by default', () => {
    const file: JsonObject = { type: 'pages', pages: [{ id: 'p1', diagram: flow() }, { id: 'p2', diagram: flow() }] };
    const args = { action: 'add_step', ids: ['a'] };
    const onSecond = runCommand(file, { name: 'animation_edit', args, page: 'p2' }, CTX).doc;
    expect(onSecond).toMatchObject({ pages: [{ diagram: flow() }, { diagram: { animate: { steps: [{ ids: ['a'] }] } } }] });
    expect(JSON.stringify(onSecond?.pages).match(/animate/g)).toHaveLength(1);
    expect(edit(file, args).doc).toMatchObject({ pages: [{ diagram: { animate: { steps: [{ ids: ['a'] }] } } }, { diagram: flow() }] });
  });
});

describe('the steps follow the document', () => {
  it('deleting an element takes it, its connections and an empty step away', () => {
    expect(stepsOf(run(STEPS, 'delete', { ids: ['a'] }))).toEqual([{ ids: ['b'], label: 'Dos', holdMs: 900 }, THREE]);
    expect(run(flow([ONE]), 'delete', { ids: ['a'] }).animate).toEqual({ preset: 'build' });
    expect(run({ ...flow(), animate: { steps: [ONE] } }, 'delete', { ids: ['a'] })).not.toHaveProperty('animate');
  });

  it('deleting or reconnecting a connection changes only the connections of the step', () => {
    expect(stepsOf(run(STEPS, 'delete', { ids: ['a->b'] }))[1]).toEqual({ ids: ['a', 'b'], label: 'Dos', holdMs: 900 });
    expect(stepsOf(run(STEPS, 'reconnect_edge', { id: 'a->b', end: 'to', node: 'c' }))[1]?.edges).toEqual([{ from: 'a', to: 'c' }]);
  });

  it('renaming changes the ids of the steps, and a copy leaves them alone', () => {
    const renamed = [{ ids: ['x'], label: 'Uno' }, { ...TWO, ids: ['x', 'b'], edges: [{ from: 'x', to: 'b' }] }, THREE];
    expect(stepsOf(run(STEPS, 'rename', { id: 'a', to: 'x' }))).toEqual(renamed);
    expect(stepsOf(run(STEPS, 'set_text', { id: 'a', text: 'Pago', followId: true }))[1]?.edges).toEqual([{ from: 'pago', to: 'b' }]);
    expect(stepsOf(run(STEPS, 'duplicate', { ids: ['a'] }))).toEqual([ONE, TWO, THREE]);
  });

  it('a task goes by its id, also when it is named by its path', () => {
    const tasks = [{ id: 'uno', name: 'Uno', start: '2026-01-05', duration: '3d' }, { id: 'dos', name: 'Dos', start: '2026-01-08', duration: '2d' }];
    const plan: JsonObject = { type: 'gantt', start: '2026-01-05', end: '2026-01-31', sections: [{ title: 'Plan', tasks }] };
    const ctx = ctxOf({ 'sections.0.tasks.0': box(0), 'sections.0.tasks.1': box(200) });
    const doc = changed(edit(plan, { action: 'add_step', ids: ['sections.0.tasks.0', 'dos'] }, ctx));
    expect(stepsOf(doc)).toEqual([{ ids: ['uno', 'dos'] }]);
    expect(stepsOf(run(doc, 'part_rename', { id: 'uno', to: 'primera' }))).toEqual([{ ids: ['primera', 'dos'] }]);
    expect(stepsOf(run(doc, 'part_delete', { ids: ['uno'] }))).toEqual([{ ids: ['dos'] }]);
  });

  it('parts named by path keep their step when others leave', () => {
    const doc: JsonObject = {
      type: 'sequence',
      participants: [{ id: 'u', label: 'U' }, { id: 's', label: 'S' }],
      steps: ['uno', 'dos', 'tres'].map((text) => ({ from: 'u', to: 's', text })),
      animate: { steps: [{ ids: ['u', 'steps.0'] }, { ids: ['steps.1'] }, { ids: ['steps.2'] }] },
    };
    expect(stepsOf(run(doc, 'part_delete', { ids: ['steps.1'] }))).toEqual([{ ids: ['u', 'steps.0'] }, { ids: ['steps.1'] }]);
  });

  it('follows each page of a file on its own', () => {
    const file: JsonObject = { type: 'pages', pages: [{ id: 'p1', diagram: STEPS }, { id: 'p2', diagram: STEPS }] };
    const next = runCommand(file, { name: 'delete', args: { ids: ['c'] }, page: 'p2' }, CTX).doc;
    expect(next).toMatchObject({ pages: [{ diagram: { animate: { steps: [ONE, TWO, THREE] } } }, { diagram: { animate: { steps: [ONE, TWO] } } }] });
  });
});

const documents = EXAMPLES
  .filter(([file]) => file.endsWith('.json') && file !== 'code-map.json')
  .flatMap(([file, path]) => {
    const doc = toJson(JSON.parse(readFileSync(path, 'utf8')));
    if (!isObject(doc) || isPagesDoc(doc)) return [];
    const { animate: _animate, ...plain } = doc;
    return [[file, plain] as const];
  });

describe('auto on the examples', () => {
  it.each(documents)('%s plays the same as without steps, also after .oak', async (_file, doc) => {
    const drawing = async (d: JsonObject): Promise<string> => (await renderDiagram(parseDiagram(d))).svg;
    const next = changed(edit(doc, { action: 'auto' }, ctxOf(await renderBoxes(doc))));
    expect(parseOak(toOak(next)).data).toEqual(next);
    const [plain, stepped] = [await drawing(doc), await drawing(next)];
    const keys = new Set(motionGraph(stepped).nodes.flatMap((n) => [n.key, n.path]));
    for (const id of stepsOf(next).flatMap((s) => (Array.isArray(s.ids) ? s.ids : []))) expect(keys).toContain(id);
    const shown = (svg: string, d: JsonObject): unknown =>
      motionTimeline(svg, { preset: 'walkthrough', spec: parseDiagram(d).animate })?.steps.map((s) => [[...s.nodes].sort(), [...s.edges].sort()]);
    expect(shown(stepped, next)).toEqual(shown(plain, doc));
  });
});
