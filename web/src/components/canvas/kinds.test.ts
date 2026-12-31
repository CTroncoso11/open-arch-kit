// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { DIAGRAM_TYPES } from 'oak-format/engine/model/diagram-types.js';
import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import { graphKind } from 'oak-format/engine/model/ops.js';
import { parseOak } from 'oak-format/engine/dsl/index.js';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import { labelSpec } from '../../../../src/model/edit/labels.ts';
import { isPiece } from '../../../../src/model/pieces.ts';
import { TEMPLATES } from '../../../../src/templates.ts';
import { useSelection } from '../../store/selection';
import { setupDom } from '../../test/setup-dom';
import { openPartDoc } from '../inspector/parts/test-utils';
import { idOf, isInOnePlace } from './dom';
import { paintSelection, planFor } from './gestures';
import { KINDS, type DrawnKind } from './kinds';
import { labelDoubleClick, useLabelEdit } from './label-edit';
import { joinsFrom } from './shape-dom';

setupDom();

beforeAll(() => {
  if (typeof CSS === 'undefined') vi.stubGlobal('CSS', { escape: (s: string) => s.replace(/["\\]/g, '\\$&') });
});
afterEach(() => useLabelEdit.getState().set(undefined));

/** What a type does not let the hand do, and why. Anything else that is missing in one type is a mistake. */
const NO_SIZE: Partial<Record<DrawnKind, string>> = {
  gantt: 'the length of a bar is its dates, and its right side changes them',
  sankey: 'the height of a bar is its amount',
  chart: 'the size of a mark is its value, and its handle changes it',
};
/** Texts that the program works out from others. */
const NO_TEXT: Partial<Record<DrawnKind, string>> = {
  chart: 'a mark says the numbers of its table, which are edited there',
  gitgraph: 'a merge or a branch says the names of its branches',
  sequence: 'a pause only has space',
  topic: 'the marks of a group are its offsets',
};

/** Pieces that their usual drag does not move, and why. */
const NO_MOVE: Partial<Record<DrawnKind, readonly [pieces: RegExp, why: string]>> = {
  gantt: [/^sections\.\d+$/, 'a section holds its tasks, and its place in the table is changed in the panel'],
  sequence: [/^steps\./, 'a step goes from one participant to another, in the order of the list'],
  mindmap: [/^root$/, 'everything hangs from the main idea'],
  gitgraph: [/^actions\./, 'a branch or a merge is where its commits say'],
  chart: [/^(series|categories)\.\d+$/, 'the place of a series or of a category is its place in the table'],
  wireframe: [/^screens\.\d+$/, 'the screens go one after the other'],
  sankey: [/^nodes\./, 'the flows say the column and the height of a node'],
  topic: [/^(groups|events)\./, 'an event is where its partition and its offset say'],
};
/** Types whose pieces are not tied to others by hand, and why. */
const NO_JOIN: Partial<Record<DrawnKind, string>> = {
  sequence: 'a message also needs its place in time, so it is added to the list',
  mindmap: 'an idea is tied by being inside another one',
  gitgraph: 'the order of the commits ties them',
  chart: 'the marks have no lines between them',
  wireframe: 'the controls have no lines between them',
  sankey: 'a flow needs an amount, so it is added in the panel',
  topic: 'the offsets say who reads what',
};

const TWO: DOMMatrixInit = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

async function draw(type: DrawnKind): Promise<{ svg: SVGSVGElement; doc: JsonObject }> {
  const template = TEMPLATES.find((one) => one.type === type);
  const doc = template && parseOak(template.content).data;
  if (!isObject(doc)) throw new Error(`no template of ${type}`);
  const { svg: text } = await renderDiagram(parseDiagram(doc), { editor: true });
  document.body.innerHTML = text;
  const svg = document.querySelector<SVGSVGElement>('svg[data-oak]');
  if (!svg) throw new Error('no drawing');
  Object.assign(svg, {
    getScreenCTM: () => ({ ...TWO, inverse: () => TWO }),
    createSVGPoint: () => ({ x: 0, y: 0, matrixTransform(this: { x: number; y: number }) { return { x: this.x, y: this.y }; } }),
  });
  openPartDoc(doc, type, []);
  return { svg, doc };
}

it('a piece that is drawn in many places has no handles', async () => {
  const { svg } = await draw('topic');
  useSelection.getState().select({ kind: 'node', ids: ['groups.0'] });
  paintSelection(svg, useSelection.getState().selection);
  expect(isInOnePlace(svg, 'groups.0')).toBe(false);
  expect(svg.querySelector('.trn, .rsz')).toBeNull();
});

describe.each(DIAGRAM_TYPES)('the hand in a diagram of type %s', (type) => {
  it('turns, resizes and writes any piece, or there is a reason not to', async () => {
    const { svg, doc } = await draw(type);
    const isGraph = graphKind(doc) !== undefined;
    const nodes = [...svg.querySelectorAll('g.oak-node')].filter((el) => idOf(el) !== '' && (isGraph ? !idOf(el).endsWith('__note') : isPiece(doc, idOf(el)) && isInOnePlace(svg, idOf(el))));
    expect(nodes.length).toBeGreaterThan(0);
    const missing = new Set<string>();
    const lost: string[] = [];
    for (const el of nodes) {
      const id = idOf(el);
      useSelection.getState().select({ kind: 'node', ids: [id] });
      paintSelection(svg, useSelection.getState().selection);
      if (!svg.querySelector('.trn:not(.mvh)')) missing.add('turn');
      if (!isGraph && !svg.querySelector('.mvh')) missing.add('go');
      if (!svg.querySelector('.rsz')) missing.add('size');
      const spec = labelSpec(doc, isGraph ? { kind: 'node', id } : { kind: 'part', path: id });
      if (!labelDoubleClick(svg, { target: el, clientX: 0, clientY: 0 })) lost.push(id);
      else expect(useLabelEdit.getState().edit?.text).toBe(spec?.text);
      useLabelEdit.getState().set(undefined);
    }
    expect(missing.has('turn')).toBe(false);
    // What its usual drag does not move goes anywhere with this handle.
    expect(missing.has('go')).toBe(false);
    expect(missing.has('size'), 'NO_SIZE').toBe(NO_SIZE[type] !== undefined);
    if (NO_TEXT[type] === undefined) expect(lost).toEqual([]);
  });

  it('moves and connects any piece, or there is a reason not to', async () => {
    const { svg, doc } = await draw(type);
    const [still] = NO_MOVE[type] ?? [];
    const isGraph = graphKind(doc) !== undefined;
    const all = [...svg.querySelectorAll('g.oak-node')].filter((el) => isGraph || isPiece(doc, idOf(el)) || still?.test(idOf(el)));
    let joined = 0;
    const stuck = all.filter((el) => {
      useSelection.getState().select({ kind: 'node', ids: [idOf(el)] });
      paintSelection(svg, useSelection.getState().selection);
      if (joinsFrom(svg, idOf(el)) || svg.querySelector('[data-grip="link"]')) joined++;
      // A finger that moves nothing moves the view: there is no selection box that looks like a plan.
      const plan = planFor(svg, { target: el, clientX: -9999, clientY: -9999, shiftKey: false, altKey: false, pointerType: 'touch' });
      return plan?.mode !== 'node' && plan?.mode !== 'part';
    });
    expect(stuck.map(idOf).filter((id) => !still?.test(id))).toEqual([]);
    expect(stuck.length > 0, 'NO_MOVE').toBe(still !== undefined);
    expect(joined === 0, 'NO_JOIN').toBe(NO_JOIN[type] !== undefined);
  });

  it('says in the table the same as its handles', () => {
    expect(KINDS[type].sizing === undefined).toBe(NO_SIZE[type] !== undefined);
  });
});
