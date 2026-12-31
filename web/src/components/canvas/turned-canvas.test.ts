// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rotatePoint } from 'oak-format/engine/geometry-rotation.js';
import type { Box, JsonObject, Point } from 'oak-format/engine/model/model.js';
import { edgeObjects, findNode } from 'oak-format/engine/model/ops.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { useCanvas } from '../../store/canvas';
import type { Selection } from '../../store/selected';
import { useSelection } from '../../store/selection';
import { setupDom } from '../../test/setup-dom';
import { docNow } from '../inspector/parts/test-utils';
import { stage, type Stage } from './canvas-fixture';
import { echoElement } from './echo';
import { endAt } from './edge-handles';
import { findInCanvas } from './find';
import { finishGesture, moveGesture, paintSelection, planFor, startGesture, type Gesture, type Plan } from './gestures';
import { layOver, TextMask } from './inplace';
import { aimAt } from './join-aim';
import { drawLocks } from './locks';
import { marqueeDrag } from './marquee';
import { drawHandles, layer } from './overlay';
import { anchorOf } from './pins';
import { refBoxes } from './presence-layer';
import { setActiveCanvas } from './registry';
import { joinAt, resizeGripAt, shapeAt } from './shape-dom';
import { seen, sidePoints, toLocal } from './turn';

setupDom();

/* A tall look for wide boxes: `a` and the shape `s` are 100 x 20, turned a quarter, so they take 20 x 100 on the page. */
const DOC: JsonObject = {
  type: 'flow',
  nodes: [{ id: 'a', label: 'Alfa', rotate: 90, w: 100, h: 20 }, { id: 'b', label: 'B' }],
  edges: [],
  positions: { a: { x: 100, y: 100, locked: false }, b: { x: 400, y: 80 } },
  shapes: [{ id: 's', kind: 'rect', x: 100, y: 300, width: 100, height: 20, rotate: 90 }],
};
const box = (x: number, y: number, w: number, h: number): string => `data-x="${x}" data-y="${y}" data-w="${w}" data-h="${h}"`;
const BODY = `<g class="oak-node" data-id="a" ${box(100, 100, 100, 20)} data-rotate="90"><g class="oak-rot" transform="rotate(90 150 110)"><rect x="100" y="100" width="100" height="20"/></g></g>
<g class="oak-node" data-id="b" ${box(400, 80, 100, 60)}><rect/></g>
<g class="oak-shapes"><g class="oak-shape sh-rect" data-id="s" data-kind="rect" ${box(100, 300, 100, 20)} data-rotate="90"><g class="oak-rot" transform="rotate(90 150 310)"><rect class="sh-body"/></g></g></g>`;

const SEEN_A: Box = { x: 140, y: 60, w: 20, h: 100 };
const CENTRE_A: Point = { x: 150, y: 110 };
/** Inside the box the document keeps, outside what is drawn. */
const EMPTY_SPOT: Point = { x: 105, y: 105 };
const ON_BODY: Point = { x: 150, y: 70 };

let st: Stage;
const nodes = (...ids: string[]): Selection => ({ kind: 'node', ids });
const select = (sel: Selection): void => {
  useSelection.getState().select(sel);
  paintSelection(st.svg, sel);
};
const at = (p: Point, target: EventTarget | null = null) => ({ target, clientX: p.x, clientY: p.y, shiftKey: true, altKey: true });
const near = (p: Point): Point => ({ x: expect.closeTo(p.x, 3), y: expect.closeTo(p.y, 3) });
const begin = (plan: Plan): Gesture => {
  const g = startGesture(st.svg, plan);
  if (!g) throw new Error('sin gesto');
  return g;
};
const dots = (selector: string): Point[] => [...st.svg.querySelectorAll(selector)].map((el) => ({ x: Number(el.getAttribute('cx')), y: Number(el.getAttribute('cy')) }));

beforeEach(() => {
  st = stage(DOC, BODY);
});
afterEach(() => setActiveCanvas(undefined));

describe('a turned element on the canvas', () => {
  it('is hit where it is drawn, not in the box the document keeps', () => {
    expect(shapeAt(st.svg, { x: 150, y: 270 })?.getAttribute('data-id')).toBe('s');
    expect(shapeAt(st.svg, { x: 105, y: 305 })).toBeUndefined();
    expect(joinAt(st.svg, null, { x: 150, y: 270 })).toBe('s');
    expect(joinAt(st.svg, null, { x: 105, y: 305 })).toBeUndefined();
    expect(endAt(st.svg, ON_BODY)).toBe('a');
    expect(endAt(st.svg, EMPTY_SPOT)).toBeUndefined();
  });

  it('keeps the boxes the commands read as they are saved', () => {
    expect(useCanvas.getState().nodeBoxes.a).toEqual({ x: 100, y: 100, w: 100, h: 20 });
  });

  it('shows its hover dots and its "+" buttons on the sides of the page it is seen on', () => {
    drawHandles(st.svg, 'a');
    expect(dots('.ov-handles .hdl')).toEqual([{ x: 150, y: 60 }, { x: 160, y: 110 }, { x: 150, y: 160 }, { x: 140, y: 110 }].map(near));
    select(nodes('a'));
    const plus = [...st.svg.querySelectorAll('.qadd')].map((el) => `${el.getAttribute('data-side')} ${el.getAttribute('transform')}`);
    expect(plus).toEqual(['top translate(150 60)', 'right translate(160 110)', 'bottom translate(150 160)', 'left translate(140 110)']);
  });

  it('gets its frame and its grips turned with it, and a grip is taken where it is drawn', () => {
    select(nodes('a'));
    const frame = st.svg.querySelector('.ov-sel > .sel, .ov-sel > g .sel');
    const turned = frame?.closest('[transform]')?.getAttribute('transform') ?? '';
    expect(turned).toContain('rotate(90 150 110)');
    const grips = st.svg.querySelector('.ov-sel g[data-rotate="90"]');
    expect(grips?.querySelectorAll('.rsz')).toHaveLength(1);
    // The bottom-right corner (200, 120) is drawn at the bottom left of the turned body.
    expect(resizeGripAt(st.svg, { x: 140, y: 160 }, null)?.getAttribute('data-handle')).toBe('se');
    expect(resizeGripAt(st.svg, { x: 200, y: 120 }, null)).toBeNull();
  });

  it('resizes along its own axes: the opposite corner does not move on the page', async () => {
    st.svg.querySelector('g.oak-node[data-id="a"]')?.setAttribute('data-h', '60');
    useCanvas.getState().setBoxes({ ...useCanvas.getState().nodeBoxes, a: { x: 100, y: 100, w: 100, h: 60 } }, {});
    select(nodes('a'));
    const kept = rotatePoint({ x: 100, y: 100 }, { x: 150, y: 130 }, 90);
    const grip = st.svg.querySelector('.rsz[data-handle="se"]');
    const plan = planFor(st.svg, { target: grip, clientX: 0, clientY: 0, shiftKey: false, altKey: false });
    if (!plan) throw new Error('sin plan');
    const g = begin(plan);
    // The drawn bottom-right corner is at (120, 180): 40 down is 40 more of width, 20 to the left is 20 more of height.
    moveGesture(st.svg, g, { ...at({ x: 100, y: 220 }), shiftKey: false });
    await vi.waitFor(() => expect(st.svg.querySelector('.ov-drop .ghost')).not.toBeNull());
    const ghost = st.svg.querySelector('.ov-drop .ghost');
    expect([ghost?.getAttribute('width'), ghost?.getAttribute('height')]).toEqual(['140', '80']);
    expect(ghost?.parentElement?.getAttribute('data-rotate')).toBe('90');
    finishGesture(st.svg, g);
    const node = findNode(docNow(), 'a');
    expect(node).toMatchObject({ w: 140, h: 80, rotate: 90 });
    const [x, y] = [Number(getAt(docNow(), 'positions.a.x')), Number(getAt(docNow(), 'positions.a.y'))];
    expect(rotatePoint({ x, y }, { x: x + 70, y: y + 40 }, 90)).toEqual(near(kept));
  });

  it('is aimed at by its body, and the line ends on it', () => {
    expect(aimAt(st.svg, 'b', EMPTY_SPOT)).toBeUndefined();
    expect(aimAt(st.svg, 'b', ON_BODY)?.id).toBe('a');
    const g = begin({ mode: 'connect', from: 'b', p0: { x: 400, y: 110 } });
    moveGesture(st.svg, g, at(CENTRE_A));
    expect(dots('.ov-drop .aim-dot')).toContainEqual(near({ x: 160, y: 110 }));
    const end = (st.svg.querySelector('.aim-line')?.getAttribute('d') ?? '').match(/[\d.]+ [\d.]+$/)?.[0];
    expect(end).toBe('160 110');
    finishGesture(st.svg, g);
    expect(edgeObjects(docNow())[0]).toMatchObject({ from: 'b', to: 'a' });
    expect(st.svg.querySelector('g.oak-edge path')?.getAttribute('d')).toMatch(/160 110$/);
  });

  it('lines others up with what is seen of it, and lands on the grid by its saved box', () => {
    const g = begin({ mode: 'node', id: 'b', ids: ['b'], p0: { x: 0, y: 0 } });
    // The left side of b goes to 141, a unit from the left side of the turned body.
    moveGesture(st.svg, g, { ...at({ x: -259, y: 200 }), altKey: false, shiftKey: false });
    expect(st.svg.querySelector('.ov-guides .guide')?.getAttribute('x1')).toBe('140');
    finishGesture(st.svg, g);
    st = stage(DOC, BODY);
    const own = begin({ mode: 'node', id: 'a', ids: ['a'], p0: CENTRE_A });
    moveGesture(st.svg, own, { ...at({ x: 150 + 63, y: 110 + 333 }), altKey: false, shiftKey: false });
    finishGesture(st.svg, own);
    expect(docNow().positions).toMatchObject({ a: { x: 160, y: 432 } });
  });

  it('a selection box takes it by its body', () => {
    const take = (from: Point, to: Point, touching = false): Selection => {
      const drag = marqueeDrag(st.svg, from, false);
      drag.move(to, touching);
      drag.finish();
      return useSelection.getState().selection;
    };
    expect(take({ x: 130, y: 50 }, { x: 170, y: 170 })).toEqual(nodes('a'));
    expect(take({ x: 95, y: 95 }, { x: 205, y: 125 })).toEqual({ kind: 'none' });
    expect(take({ x: 100, y: 95 }, { x: 130, y: 125 }, true)).toEqual({ kind: 'none' });
    expect(take({ x: 100, y: 95 }, { x: 145, y: 125 }, true)).toEqual(nodes('a'));
  });

  it('find and the people here frame what is seen; comments and padlocks sit on its drawn corner', () => {
    expect(findInCanvas(st.svg, docNow(), 'alfa')[0]?.box).toEqual(SEEN_A);
    expect(refBoxes(st.svg, 'a')).toEqual([SEEN_A]);
    expect(anchorOf(st.svg, { x: 0, y: 0, on: 'a' })).toEqual(near({ x: 160, y: 160 }));
    drawLocks(st.svg, { ...DOC, positions: { a: { x: 100, y: 100, locked: true } } });
    expect(layer(st.svg, 'locks').querySelector('.lock')?.getAttribute('transform')).toBe('translate(160 160)');
  });

  it('its text is edited turned with it while it can be read, else upright over it', () => {
    const area = { box: { x: 100, y: 100, w: 100, h: 20 }, texts: [], around: [] };
    const over = (turn: number) => layOver(st.svg, new TextMask(), { ...area, box: { ...area.box, turn } }, {})?.place;
    expect(over(30)).toMatchObject({ turn: 30, rect: { left: 100, top: 100, width: 100, height: 20 } });
    expect(over(180)).toBeDefined();
    expect(over(180)?.turn).toBeUndefined();
  });

  it('is drawn turned at once, before the server answers', () => {
    st.svg.querySelector('g.oak-node[data-id="a"]')?.remove();
    echoElement('a');
    const g = st.svg.querySelector('g.oak-node[data-id="a"]');
    expect(g?.getAttribute('data-rotate')).toBe('90');
    expect(g?.querySelector('.oak-rot')?.getAttribute('transform')).toMatch(/^rotate\(90 /);
    expect(g?.getAttribute('data-x')).toBe('100');
  });
});

describe('geometry of a turned box', () => {
  it('goes to its own axes and back, and meets the lines of its centre on its body', () => {
    const b = { x: 0, y: 0, w: 100, h: 100, turn: 45 };
    expect(seen(b)).toEqual({ x: expect.closeTo(-20.71, 2), y: expect.closeTo(-20.71, 2), w: expect.closeTo(141.42, 2), h: expect.closeTo(141.42, 2) });
    expect(toLocal({ x: 50, y: 50 - 70.71 }, b)).toEqual({ x: expect.closeTo(0, 1), y: expect.closeTo(0, 1) });
    expect(sidePoints(b).top).toEqual({ x: 50, y: -20.7 });
    const diamond = [[{ x: 0.5, y: 0 }, { x: 1, y: 0.5 }, { x: 0.5, y: 1 }, { x: 0, y: 0.5 }, { x: 0.5, y: 0 }]];
    expect(sidePoints({ ...b, outline: diamond }).top).toEqual({ x: 50, y: 14.6 });
    expect(sidePoints({ x: 0, y: 0, w: 100, h: 50 })).toEqual({ top: { x: 50, y: 0 }, right: { x: 100, y: 25 }, bottom: { x: 50, y: 50 }, left: { x: 0, y: 25 } });
  });
});
