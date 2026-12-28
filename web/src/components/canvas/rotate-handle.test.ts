// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JsonObject, Point, Selection } from 'oak-format/engine/model/model.js';
import { findNode } from 'oak-format/engine/model/ops.js';
import { findShape } from 'oak-format/engine/model/shapes.js';
import { routeFromContext, type RouteContext } from 'oak-format/engine/render/route.js';
import { handleCanvasKey } from '../../hooks/useCanvasKeys';
import { useDoc } from '../../store/doc';
import { useSelection } from '../../store/selection';
import { setupDom } from '../../test/setup-dom';
import { docNow } from '../inspector/parts/test-utils';
import { stage, type Stage } from './canvas-fixture';
import { finishGesture, moveGesture, paintSelection, planFor, restoreGesture, startGesture, type Gesture } from './gestures';
import { drawPins } from './pins';
import { setActiveCanvas } from './registry';
import { turnDoubleClick } from './rotate-handle';

setupDom();

const DOC: JsonObject = {
  type: 'flow',
  nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B', rotate: 30 }, { id: 'c', label: 'C' }],
  edges: [{ from: 'a', to: 'b' }],
  positions: { a: { x: 0, y: 0 }, b: { x: 300, y: 0 }, c: { x: 600, y: 0, locked: true } },
  shapes: [
    { id: 's', kind: 'rect', x: 0, y: 200, width: 100, height: 60 },
    { id: 'f', kind: 'arrow', x: 0, y: 400, x2: 100, y2: 400 },
  ],
};

const ctx: RouteContext = {
  edges: [{ id: 'e0', from: 'a', to: 'b' }],
  leaves: { a: { x: 0, y: 0, width: 100, height: 60 }, b: { x: 300, y: 0, width: 100, height: 60 } },
  obstacles: [],
  centered: [],
  turns: { b: { angle: 30 } },
};

const box = (x: number, y: number, w = 100, h = 60): string => `data-x="${x}" data-y="${y}" data-w="${w}" data-h="${h}"`;
const BODY = `<metadata class="oak-route">${JSON.stringify(ctx)}</metadata>
<g class="oak-edge" data-index="0" data-from="a" data-to="b"><path d="M0 0L1 1"/><path class="oak-hit" d="M0 0L1 1"/></g>
<g class="oak-node" data-id="a" ${box(0, 0)}><rect/></g>
<g class="oak-node" data-id="b" ${box(300, 0)} data-rotate="30"><g class="oak-rot" transform="rotate(30 350 30)"><rect/></g></g>
<g class="oak-node" data-id="c" ${box(600, 0)}><rect/></g>
<g class="oak-shapes"><g class="oak-shape sh-rect" data-id="s" data-kind="rect" ${box(0, 200)}><rect class="sh-body"/></g>
<g class="oak-shape sh-arrow" data-id="f" data-kind="arrow" ${box(0, 396, 100, 8)} data-ends="0,400,100,400"><path class="sh-body" d="M0 400L100 400"/></g></g>`;

let st: Stage;
let frame: FrameRequestCallback | undefined;

const select = (sel: Selection): void => {
  useSelection.getState().select(sel);
  paintSelection(st.svg, sel);
};
const nodes = (...ids: string[]): Selection => ({ kind: 'node', ids });
const handle = (): Element | null => st.svg.querySelector('.ov-sel .trn');
const at = (p: Point, shiftKey = false, target: EventTarget | null = null) => ({ target, clientX: p.x, clientY: p.y, shiftKey, altKey: false });
const spot = (el: Element | null): Point => {
  const [x = NaN, y = NaN] = (el?.getAttribute('transform') ?? '').match(/-?[\d.]+(?:e-?\d+)?/g)?.map(Number) ?? [];
  return { x, y };
};
const near = (p: Point): Point => ({ x: expect.closeTo(p.x, 3), y: expect.closeTo(p.y, 3) });
/** A point at `degrees` clockwise from straight above `c`. */
const around = (c: Point, degrees: number, r = 100): Point => ({ x: c.x + r * Math.sin((degrees * Math.PI) / 180), y: c.y - r * Math.cos((degrees * Math.PI) / 180) });

function grab(): Gesture {
  const knob = handle();
  const plan = planFor(st.svg, at(spot(knob), false, knob));
  const g = plan && startGesture(st.svg, plan);
  if (!g) throw new Error('sin gesto');
  return g;
}
const rotateOf = (id: string): unknown => (findNode(docNow(), id) ?? findShape(docNow(), id))?.rotate;
const steps = (): number => useDoc.getState().past.length;
const tag = (): string | null | undefined => st.svg.querySelector('.ov-drop .turn-tag')?.textContent;

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
    frame = run;
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', () => {
    frame = undefined;
  });
  st = stage(DOC, BODY);
});
afterEach(() => setActiveCanvas(undefined));

const A = { x: 50, y: 30 };
const B = { x: 350, y: 30 };

describe('the turn handle', () => {
  it('sits over the top of a lone element and turns with it', () => {
    select(nodes('a'));
    expect(spot(handle())).toEqual({ x: 50, y: -52 });
    select(nodes('b'));
    expect(spot(handle())).toEqual(near(around(B, 30, 82)));
    expect(handle()?.getAttribute('aria-label')).toBe('Girar');
  });

  it('is one over several, and there is none for a locked element, an arrow or a drawing that cannot be edited', () => {
    select(nodes('a', 'b'));
    expect(st.svg.querySelectorAll('.ov-sel .trn')).toHaveLength(1);
    select(nodes('c'));
    expect(handle()).toBeNull();
    select({ kind: 'shape', ids: ['f'] });
    expect(handle()).toBeNull();
    select({ kind: 'shape', ids: ['s'] });
    expect(handle()).not.toBeNull();
    useDoc.setState({ access: 'view' });
    select(nodes('a'));
    expect(handle()).toBeNull();
  });

  it('turns live in stops of 15 degrees and writes one undo step', () => {
    select(nodes('a'));
    const before = steps();
    const g = grab();
    moveGesture(st.svg, g, at(around(A, 40)));
    const el = st.svg.querySelector('g.oak-node[data-id="a"]');
    expect(tag()).toBe('45°');
    expect(el?.getAttribute('transform')).toBe('rotate(45 50 30)');
    expect(rotateOf('a')).toBeUndefined();
    moveGesture(st.svg, g, at(around(A, 88)));
    expect(tag()).toBe('90°');
    finishGesture(st.svg, g);
    expect(rotateOf('a')).toBe(90);
    expect(steps()).toBe(before + 1);
    expect(el?.getAttribute('data-rotate')).toBe('90');
    expect(spot(handle())).toEqual(near({ x: 50 + 82, y: 30 }));
    expect(st.svg.querySelectorAll('.ov-drop > *')).toHaveLength(0);
  });

  it('the shadow of an upright element does not turn with it', () => {
    const el = st.svg.querySelector('g.oak-node[data-id="a"]');
    if (el) el.innerHTML = '<g class="oak-shadow-hard"><rect/><text transform="translate(1 2)">A</text></g>';
    select(nodes('a'));
    const g = grab();
    moveGesture(st.svg, g, at(around(A, 90)));
    expect(el?.hasAttribute('transform')).toBe(false);
    expect([...(el?.querySelectorAll('.oak-shadow-hard > *') ?? [])].map((c) => c.getAttribute('transform'))).toEqual(['rotate(90 50 30)', 'rotate(90 50 30) translate(1 2)']);
    restoreGesture(st.svg, g);
    expect([...(el?.querySelectorAll('.oak-shadow-hard > *') ?? [])].map((c) => c.getAttribute('transform'))).toEqual([null, 'translate(1 2)']);
  });

  it('Shift turns freely, in whole degrees', () => {
    select(nodes('b'));
    const g = grab();
    moveGesture(st.svg, g, at(around(B, 37.2), true));
    expect(tag()).toBe('37°');
    expect(st.svg.querySelector('g.oak-node[data-id="b"] .oak-rot')?.getAttribute('transform')).toBe('rotate(37 350 30)');
    finishGesture(st.svg, g);
    expect(rotateOf('b')).toBe(37);
  });

  it('going back to 0 takes the turn out', () => {
    select(nodes('b'));
    const g = grab();
    moveGesture(st.svg, g, at(around(B, 3)));
    finishGesture(st.svg, g);
    expect(findNode(docNow(), 'b')).not.toHaveProperty('rotate');
    expect(st.svg.querySelector('g.oak-node[data-id="b"]')?.hasAttribute('data-rotate')).toBe(false);
  });

  it('Escape leaves everything as it was, and a drag that ends where it began writes nothing', () => {
    select(nodes('b'));
    const before = steps();
    const sheet = st.svg.querySelector('g.oak-node[data-id="b"]')?.outerHTML;
    const g = grab();
    moveGesture(st.svg, g, at(around(B, 120)));
    frame?.(0);
    expect(st.svg.querySelector('g.oak-edge path')?.getAttribute('d')).not.toBe('M0 0L1 1');
    restoreGesture(st.svg, g);
    expect(st.svg.querySelector('g.oak-node[data-id="b"]')?.outerHTML.replace(' class="oak-node"', '')).toBe(sheet?.replace(' class="oak-node"', ''));
    expect(st.svg.querySelector('g.oak-edge path')?.getAttribute('d')).toBe('M0 0L1 1');
    const again = grab();
    moveGesture(st.svg, again, at(around(B, 90)));
    moveGesture(st.svg, again, at(around(B, 31)));
    finishGesture(st.svg, again);
    expect(rotateOf('b')).toBe(30);
    expect(steps()).toBe(before);
    expect(st.svg.querySelector<SVGGElement>('.ov-sel')?.style.visibility).toBe('');
  });

  it('the lines follow while it turns, as the server will draw them', () => {
    select(nodes('b'));
    const g = grab();
    moveGesture(st.svg, g, at(around(B, 60)));
    frame?.(0);
    const laid = routeFromContext({ ...ctx, turns: { b: { angle: 60 } } }).get('e0')?.points.at(-1);
    const d = st.svg.querySelector('g.oak-edge path')?.getAttribute('d') ?? '';
    expect(laid).toBeDefined();
    expect(d.endsWith(`${laid?.x} ${laid?.y}`)).toBe(true);
  });

  it('several turn each around its own centre, by the same angle, in one step', () => {
    select({ kind: 'mixed', nodes: ['a', 'b', 'c'], zones: [], shapes: ['s'] });
    const before = steps();
    const stored = docNow().positions;
    const g = grab();
    const over = spot(handle());
    // They reach from 28 under the handle down to the bottom of the shape.
    const pivot = { x: over.x, y: (over.y + 28 + 260) / 2 };
    moveGesture(st.svg, g, at(around(pivot, 47)));
    expect(tag()).toBe('+45°');
    expect(st.svg.querySelectorAll('.ov-drop .turn-box')).toHaveLength(3);
    finishGesture(st.svg, g);
    expect([rotateOf('a'), rotateOf('b'), rotateOf('c'), rotateOf('s')]).toEqual([45, 75, undefined, 45]);
    expect(docNow().positions).toEqual(stored);
    expect(steps()).toBe(before + 1);
  });

  it('a comment on the element stays on its corner', () => {
    drawPins(st.svg, [{ id: 'k', n: 1, x: 0, y: 0, on: 'a', by: '', text: 'x', at: '', resolved: false, replies: [] }], { unresolvedOnly: false, focus: undefined });
    select(nodes('a'));
    const g = grab();
    moveGesture(st.svg, g, at(around(A, 90)));
    // The top-right corner (100, 0) goes to the bottom right, a quarter turn around (50, 30).
    expect(spot(st.svg.querySelector('.ov-pins .pin'))).toEqual(near({ x: 80, y: 80 }));
    restoreGesture(st.svg, g);
    expect(spot(st.svg.querySelector('.ov-pins .pin'))).toEqual({ x: 100, y: 0 });
  });

  it('double click on it goes back to 0', () => {
    select(nodes('b'));
    expect(turnDoubleClick(st.svg, st.svg.querySelector('.oak-node'))).toBe(false);
    expect(turnDoubleClick(st.svg, handle()?.querySelector('.trn-dot') ?? null)).toBe(true);
    expect(findNode(docNow(), 'b')).not.toHaveProperty('rotate');
  });

  it('a finger can take it', () => {
    select(nodes('a'));
    const knob = handle();
    expect(planFor(st.svg, { ...at(spot(knob), false, knob), pointerType: 'touch' })?.mode).toBe('custom');
  });
});

describe('turning with the keyboard', () => {
  const press = (key: string, shiftKey = false): boolean => handleCanvasKey(new KeyboardEvent('keydown', { key, shiftKey }));

  it('G and Shift+G turn 15 degrees each way; presses in a row are one step', () => {
    select(nodes('a', 'b'));
    const before = steps();
    expect(press('g')).toBe(true);
    expect(press('g')).toBe(true);
    expect([rotateOf('a'), rotateOf('b')]).toEqual([30, 60]);
    expect(press('G', true)).toBe(true);
    expect([rotateOf('a'), rotateOf('b')]).toEqual([15, 45]);
    expect(steps()).toBe(before + 1);
  });

  it('does nothing for a locked element or without a selection', () => {
    select(nodes('c'));
    expect(press('g')).toBe(false);
    select({ kind: 'none' });
    expect(press('g')).toBe(false);
    expect(rotateOf('c')).toBeUndefined();
  });
});
