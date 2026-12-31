// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { useCanvas } from '../../store/canvas';
import { usePreview } from '../../store/preview';
import { useSelection } from '../../store/selection';
import { setupDom } from '../../test/setup-dom';
import { FLOW, hit, mountCanvas, stage, type Mounted, type Stage } from './canvas-fixture';
import { reconnectPlan } from './edge-handles';
import { moveGesture, paintSelection, planFor, startGesture, type Plan } from './gestures';
import { drawDrop, drawHandles, layer } from './overlay';
import { setActiveCanvas } from './registry';

setupDom();

/* What the canvas does many times a second: it does not read the whole drawing each time, and what is seen is the same. */

let st: Stage;
const at = (target: Element, clientX: number, clientY: number) => ({ target, clientX, clientY, shiftKey: false, altKey: false });
const reads = (svg: SVGSVGElement, selector: string): (() => number) => {
  const all = vi.spyOn(svg, 'querySelectorAll');
  return () => all.mock.calls.filter(([asked]) => asked === selector).length;
};

beforeEach(() => {
  st = stage();
  useSelection.getState().clear();
});
afterEach(() => {
  setActiveCanvas(undefined);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a box that the zoom made small', () => {
  const PORT = '<g class="oak-port" data-port="out" data-side="right"><circle cx="100" cy="25" r="4"/></g>';
  const zoom = (k: number): void => {
    st.ctm = { a: k, b: 0, c: 0, d: k, e: 0, f: 0 };
  };
  const press = (k: number): Plan | undefined => {
    zoom(k);
    return planFor(st.svg, at(hit(st.svg, '.oak-port circle'), 98 * k, 25 * k));
  };
  beforeEach(() => {
    hit(st.svg, 'g.oak-node[data-id="a"]').insertAdjacentHTML('beforeend', PORT);
  });

  it('moves when it is dragged by its port, that draws a line at the usual zoom', () => {
    expect(press(1)).toMatchObject({ mode: 'connect', from: 'a.out' });
    expect(press(0.6)).toMatchObject({ mode: 'connect', from: 'a.out' });
    expect(press(0.21)).toMatchObject({ mode: 'node', id: 'a' });
  });

  it('is not covered by the dots that start a line, and has its "+" when it is chosen', () => {
    const dots = (k: number): number => {
      zoom(k);
      drawHandles(st.svg, 'a');
      return layer(st.svg, 'handles').childElementCount;
    };
    expect([dots(1), dots(0.6), dots(0.21)]).toEqual([4, 4, 0]);
    paintSelection(st.svg, { kind: 'node', ids: ['a'] });
    expect(planFor(st.svg, at(hit(st.svg, '.qadd-hit'), 0, 0))).toMatchObject({ mode: 'connect', from: 'a' });
  });

  it('keeps its dots when it is small at 100% too', () => {
    hit(st.svg, 'g.oak-node[data-id="a"]').setAttribute('data-w', '20');
    zoom(1);
    drawHandles(st.svg, 'a');
    expect(layer(st.svg, 'handles').childElementCount).toBe(4);
  });
});

describe('a gesture', () => {
  it('that draws a line reads once what it can end on', () => {
    const count = reads(st.svg, 'g.oak-node[data-id]');
    const gesture = startGesture(st.svg, { mode: 'connect', from: 'a', p0: { x: 100, y: 25 } });
    if (!gesture) throw new Error('no gesture');
    for (const x of [380, 420, 450]) moveGesture(st.svg, gesture, at(st.svg, x, 25));
    expect(gesture).toMatchObject({ aim: { id: 'c' } });
    moveGesture(st.svg, gesture, at(st.svg, 250, 25));
    expect(gesture).toMatchObject({ aim: { id: 'b' } });
    expect(count()).toBe(1);
  });

  it('that takes an end to another box reads once where it can go', () => {
    useSelection.getState().select({ kind: 'edge', index: 0 });
    paintSelection(st.svg, { kind: 'edge', index: 0 });
    const drag = reconnectPlan(st.svg, hit(st.svg, '.rcn[data-end="to"]'))?.(st.svg);
    if (!drag) throw new Error('no drag');
    const boxes = vi.spyOn(st.svg, 'querySelectorAll');
    for (const x of [380, 420, 450]) drag.move({ x, y: 25 }, false);
    expect(boxes.mock.calls.filter(([asked]) => asked.includes('oak-node'))).toHaveLength(0);
    expect(st.svg.querySelector('.tgt-tag')).not.toBeNull();
    drag.restore();
  });

  it('keeps the mark of the place under it until it is over another one', () => {
    st.svg.insertAdjacentHTML('afterbegin', ['l', 'm'].map((id, i) => `<g class="oak-lane" data-id="${id}" data-x="${i * 100}" data-y="0" data-w="100" data-h="90"><rect/></g>`).join(''));
    const mark = (x: number | undefined): Element | null => {
      drawDrop(st.svg, x === undefined ? undefined : { x, y: 5 }, 'oak-lane');
      return layer(st.svg, 'drop').firstElementChild;
    };
    const first = mark(10);
    expect(first).not.toBeNull();
    expect(mark(20)).toBe(first);
    const second = mark(120);
    expect(second).not.toBe(first);
    expect(mark(undefined)).toBeNull();
    expect(mark(120)).not.toBeNull();
    layer(st.svg, 'drop').replaceChildren();
    expect(mark(120)).not.toBeNull();
  });
});

describe('a chosen line', () => {
  it('is painted again without laying the lines of the drawing', () => {
    const asked = vi.spyOn(st.svg, 'querySelector');
    paintSelection(st.svg, { kind: 'edge', index: 0 });
    expect(st.svg.querySelectorAll('.rcn')).toHaveLength(2);
    expect(asked.mock.calls.filter(([selector]) => selector.startsWith('metadata'))).toEqual([]);
  });
});

describe('the canvas on the page', () => {
  let mounted: Mounted;
  let frames: Map<number, FrameRequestCallback>;
  const nextFrame = (): void => {
    const now = [...frames.values()];
    frames.clear();
    for (const run of now) run(0);
  };
  beforeEach(() => {
    frames = new Map();
    let id = 0;
    mounted = mountCanvas(st.svg);
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
      frames.set(++id, run);
      return id;
    });
    vi.stubGlobal('cancelAnimationFrame', (asked: number) => frames.delete(asked));
  });
  afterEach(() => mounted.canvas.dispose());
  const page = (): Document => mounted.svg().ownerDocument;
  const wheel = (): void => {
    page().dispatchEvent(new WheelEvent('wheel', { deltaY: -50, clientX: 10, clientY: 10, bubbles: true, cancelable: true }));
  };
  const scale = (): number => Number(/scale\(([\d.]+)\)/.exec(page().body.style.transform)?.[1]);

  it('goes with the wheel at once, and paints what is over the drawing once in each frame', () => {
    const setZoom = vi.fn(useCanvas.getState().setZoom);
    useCanvas.setState({ setZoom });
    const before = scale();
    for (let i = 0; i < 5; i++) wheel();
    expect(scale()).toBeCloseTo(Math.min(4, before * Math.exp(0.5)), 5);
    expect(setZoom).not.toHaveBeenCalled();
    nextFrame();
    expect(setZoom).toHaveBeenCalledTimes(1);
    expect(useCanvas.getState().zoom).toBeCloseTo(scale(), 4);
    nextFrame();
    expect(setZoom).toHaveBeenCalledTimes(1);
  });

  it('leaves nothing for later when it goes away', () => {
    wheel();
    mounted.canvas.dispose();
    expect(frames.size).toBe(0);
  });

  it('puts the sheet of a new drawing without reading the styles of its page', () => {
    const parse = vi.spyOn(DOMParser.prototype, 'parseFromString');
    const sheet = `<div class="oak-sheet" style="width:9px"><header>T &amp; U</header><svg data-oak="flow"><g class="oak-node" data-id="new" data-x="0" data-y="0" data-w="9" data-h="9"><rect/></g></svg></div>`;
    const html = `<!DOCTYPE html><html><head><title>t</title><style>.oak-sheet{color:red}</style></head><body>\n${sheet}\n<script>var a='<div class="oak-sheet">'</script></body></html>`;
    usePreview.setState({ html, source: JSON.stringify(FLOW satisfies JsonObject), revision: usePreview.getState().revision + 1 });
    expect(page().querySelectorAll('.oak-sheet')).toHaveLength(1);
    const shown = page().querySelector('.oak-sheet');
    expect(shown?.getAttribute('style')).toBe('width:9px');
    expect(shown?.querySelector('header')?.textContent).toBe('T & U');
    expect(shown?.querySelector('[data-id="new"]')).not.toBeNull();
    expect(parse.mock.calls.map(([text]) => text).filter((text) => text.includes('<style>'))).toEqual([]);
  });
});
