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
import { paintSelection } from './gestures';
import { KINDS, type DrawnKind } from './kinds';
import { labelDoubleClick, useLabelEdit } from './label-edit';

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
      if (!svg.querySelector('.trn')) missing.add('turn');
      if (!svg.querySelector('.rsz')) missing.add('size');
      const spec = labelSpec(doc, isGraph ? { kind: 'node', id } : { kind: 'part', path: id });
      if (!labelDoubleClick(svg, { target: el, clientX: 0, clientY: 0 })) lost.push(id);
      else expect(useLabelEdit.getState().edit?.text).toBe(spec?.text);
      useLabelEdit.getState().set(undefined);
    }
    expect(missing.has('turn')).toBe(false);
    expect(missing.has('size'), 'NO_SIZE').toBe(NO_SIZE[type] !== undefined);
    if (NO_TEXT[type] === undefined) expect(lost).toEqual([]);
  });

  it('says in the table the same as its handles', () => {
    expect(KINDS[type].sizing === undefined).toBe(NO_SIZE[type] !== undefined);
  });
});
