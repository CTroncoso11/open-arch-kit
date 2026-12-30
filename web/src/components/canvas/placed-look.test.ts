// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { elementBox, seenNodeBoxes } from './boxes';
import { stage, type Stage } from './canvas-fixture';
import { finishGesture, moveGesture, paintSelection, planFor, startGesture } from './gestures';
import { setActiveCanvas } from './registry';
import { turnable } from './trace';
import { placeIn, turnedOf } from './turn';
import { useCanvas } from '../../store/canvas';
import { useSelection } from '../../store/selection';
import { setupDom } from '../../test/setup-dom';
import { docNow } from '../inspector/parts/test-utils';

setupDom();

const DOC: JsonObject = {
  type: 'flow',
  format: 5,
  nodes: [{ id: 'a', label: 'A', shiftX: 60, shiftY: 90, scale: 1.5, w: 120, h: 60 }, { id: 'b', label: 'B' }],
  edges: [],
  positions: { a: { x: 100, y: 100 }, b: { x: 600, y: 100 } },
};
const DRESS = '<g class="oak-dress" transform="translate(220 220) scale(1.5) translate(-160 -130)"><rect x="100" y="100" width="120" height="60"/></g>';
const node = (inside: string): string => `<g class="oak-node" data-id="a" data-x="100" data-y="100" data-w="120" data-h="60">${inside}</g><g class="oak-node" data-id="b" data-x="600" data-y="100" data-w="120" data-h="60"><rect/></g>`;
/** 180 x 90 around (220, 220). */
const SEEN = { x: 130, y: 175, w: 180, h: 90 };

let st: Stage;
const group = (): Element => {
  const el = st.svg.querySelector('g.oak-node[data-id="a"]');
  if (!el) throw new Error('sin caja');
  return el;
};
const open = (inside: string): void => {
  st = stage(DOC, node(inside));
};
beforeEach(() => open(DRESS));
afterEach(() => setActiveCanvas(undefined));

describe('a box that its look takes to another place', () => {
  it.each([
    ['alone', DRESS],
    ['inside the layers of an animation', `<g class="oak-ground"><g class="oak-own">${DRESS}</g></g>`],
  ])('is measured where it is seen, %s', (_, inside) => {
    open(inside);
    expect(turnedOf(group())).toEqual(SEEN);
    expect(elementBox('a')).toEqual(SEEN);
    expect(seenNodeBoxes(st.svg)).toMatchObject({ a: SEEN, b: { x: 600 } });
  });

  it('keeps the place of the file apart', () => {
    expect(useCanvas.getState().nodeBoxes.a).toEqual({ x: 100, y: 100, w: 120, h: 60 });
    const { toStored, toSeen } = placeIn(group());
    expect(toSeen({ x: 100, y: 100, w: 120, h: 60 })).toEqual(SEEN);
    expect(toStored({ x: SEEN.x, y: SEEN.y })).toEqual({ x: 100, y: 100 });
  });

  it('turns what is inside its look', () => {
    open('<g class="oak-dress" transform="translate(220 220) translate(-160 -130)"><g class="oak-rot"><rect/></g></g>');
    expect(turnable(group()).map((el) => el.getAttribute('class'))).toEqual(['oak-rot']);
  });

  it('is resized from its own corner, and saves its size without the scale', () => {
    useSelection.getState().select({ kind: 'node', ids: ['a'] });
    paintSelection(st.svg, useSelection.getState().selection);
    const grip = st.svg.querySelector('.rsz[data-handle="e"]');
    expect(Number(grip?.getAttribute('x')) + Number(grip?.getAttribute('width')) / 2).toBeCloseTo(SEEN.x + SEEN.w, 3);
    const at = (x: number) => ({ target: grip, clientX: x, clientY: 220, shiftKey: false, altKey: true });
    const plan = planFor(st.svg, at(310));
    const drag = plan && startGesture(st.svg, plan);
    if (!drag) throw new Error('sin gesto');
    moveGesture(st.svg, drag, at(340));
    finishGesture(st.svg, drag);
    expect(docNow().nodes).toMatchObject([{ w: 140, h: 60, scale: 1.5 }, {}]);
  });
});
