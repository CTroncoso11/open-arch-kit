// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { roundedPathData } from 'oak-format/engine/render/geometry.js';
import { routeFromContext, type RouteContext } from 'oak-format/engine/render/route.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { edgeAt } from 'oak-format/engine/model/ops.js';
import { useDoc } from '../../store/doc';
import { useSelection } from '../../store/selection';
import { setupDom } from '../../test/setup-dom';
import { docNow } from '../inspector/parts/test-utils';
import { hit, stage, type Stage } from './canvas-fixture';
import { nearestSide, reconnectPlan } from './edge-handles';
import { midpoint } from './edge-geometry';
import { paintSelection, partDoubleClick, planFor } from './gestures';
import { reconnectEnd } from './node-actions';
import { setActiveCanvas } from './registry';
import { insertVia, isRedundant, midFits, onEdgeHandle, onLine, routePlan, shareOnPath, slideSegment, viaAfterSlide } from './route-handles';

setupDom();

describe('route helpers', () => {
  it('measures the share of the line at the projection of a point', () => {
    expect(shareOnPath([{ x: 0, y: 0 }, { x: 100, y: 0 }], { x: 25, y: 5 })).toBe(0.25);
    expect(shareOnPath([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }], { x: 130, y: 50 })).toBe(0.75);
    expect(shareOnPath([{ x: 5, y: 5 }], { x: 0, y: 0 })).toBe(0);
  });

  it('slides one segment along its normal', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 100 },
      { x: 120, y: 100 },
    ];
    expect(slideSegment(points, 1, 30)).toEqual([
      { x: 0, y: 0 },
      { x: 80, y: 0 },
      { x: 80, y: 100 },
      { x: 120, y: 100 },
    ]);
    expect(slideSegment(points, 2, -10)[2]).toEqual({ x: 50, y: 90 });
    expect(points[1]).toEqual({ x: 50, y: 0 });
  });

  it('keeps the existing via points and adds the two moved corners in path order', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 50 },
      { x: 60, y: 50 },
      { x: 60, y: 120 },
      { x: 100, y: 120 },
    ];
    expect(viaAfterSlide([{ x: 20, y: 30 }, { x: 80, y: 120 }], points, 3, 25)).toEqual([
      { x: 20, y: 30 },
      { x: 85, y: 50 },
      { x: 85, y: 120 },
      { x: 80, y: 120 },
    ]);
  });

  it('moves a via point that sits on the slid segment instead of keeping a stale copy', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 100 },
      { x: 120, y: 100 },
    ];
    expect(viaAfterSlide([{ x: 50, y: 0 }, { x: 50, y: 100 }], points, 1, 30)).toEqual([
      { x: 80, y: 0 },
      { x: 80, y: 100 },
    ]);
  });

  it('inserts a via point between its neighbours along the line', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 200, y: 0 },
      { x: 300, y: 0 },
    ];
    const via = [
      { x: 100, y: 0 },
      { x: 200, y: 0 },
    ];
    const at = { x: 150, y: 0 };
    expect(insertVia(via, points, at)).toEqual([{ x: 100, y: 0 }, at, { x: 200, y: 0 }]);
    expect(insertVia(via, points, { x: 20, y: 0 })[0]).toEqual({ x: 20, y: 0 });
    expect(insertVia(via, points, { x: 280, y: 0 })[2]).toEqual({ x: 280, y: 0 });
    expect(insertVia([], points, at)).toEqual([at]);
  });

  it('finds the side of a box nearest a point', () => {
    const box = { x: 0, y: 0, w: 100, h: 40 };
    expect(nearestSide(box, { x: 98, y: 20 })).toBe('right');
    expect(nearestSide(box, { x: 3, y: 20 })).toBe('left');
    expect(nearestSide(box, { x: 50, y: 2 })).toBe('top');
    expect(nearestSide(box, { x: 50, y: 39 })).toBe('bottom');
  });

  it('tells a bend that lies on the line between its neighbours (within 4 screen px)', () => {
    const a = { x: 0, y: 0 };
    const b = { x: 100, y: 0 };
    expect(isRedundant(a, { x: 50, y: 3 }, b, 1)).toBe(true);
    expect(isRedundant(a, { x: 50, y: 6 }, b, 1)).toBe(false);
    expect(isRedundant(a, { x: 130, y: 0 }, b, 1)).toBe(false);
    expect(isRedundant(a, { x: 50, y: 6 }, b, 2)).toBe(true);
    expect(isRedundant(a, { x: 50, y: 3 }, b, 0.5)).toBe(false);
  });

  it('fits a midpoint in one hit target of room, two beside an edge end', () => {
    expect(midFits(24, false)).toBe(true);
    expect(midFits(23, false)).toBe(false);
    expect(midFits(47, true)).toBe(false);
    expect(midFits(48, true)).toBe(true);
  });

  it('tells a point on the drawn line (within 4 screen px)', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ];
    expect(onLine(points, { x: 50, y: 3 }, 1)).toBe(true);
    expect(onLine(points, { x: 97, y: 60 }, 1)).toBe(true);
    expect(onLine(points, { x: 50, y: 20 }, 1)).toBe(false);
  });

  it('finds the point halfway along a polyline', () => {
    expect(midpoint([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }])).toEqual({ x: 100, y: 0 });
    expect(midpoint([{ x: 5, y: 5 }])).toEqual({ x: 5, y: 5 });
    expect(midpoint([])).toBeUndefined();
  });
});

const box = (id: string, [x, y, w, h]: readonly number[]): string =>
  `<g class="oak-node" data-id="${id}" data-x="${x}" data-y="${y}" data-w="${w}" data-h="${h}"><rect/><text>${id}</text></g>`;

const edge = (index: number, d: string): string => `<g class="oak-edge" data-index="${index}"><path d="${d}"/><path class="oak-hit" d="${d}"/></g>`;

const DOC: JsonObject = {
  type: 'flow',
  nodes: [
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
    { id: 'c', label: 'C' },
  ],
  edges: [
    { from: 'a', to: 'b', label: 'sí' },
    { from: 'b', to: 'c', route: 'straight', via: [{ x: 450, y: 100 }] },
    { from: 'c', to: 'a', route: 'curved' },
  ],
};

const SVG =
  box('a', [0, 0, 100, 50]) +
  box('b', [300, 200, 100, 50]) +
  box('c', [500, 0, 100, 50]) +
  edge(0, 'M100 25L200 25L200 225L300 225') +
  edge(1, 'M400 225L450 100L500 25') +
  edge(2, 'M500 40L300 60L100 40') +
  '<g class="oak-elabel" data-index="0" data-x="130" data-y="5" data-w="40" data-h="16"><text>sí</text></g>';

const handles = (svg: SVGSVGElement, cls: string): Element[] => [...svg.querySelectorAll(`.oak-ov .${cls}`)];

const run = (svg: SVGSVGElement, target: Element, ...moves: { x: number; y: number }[]): boolean => {
  const begin = routePlan(svg, target);
  const d = begin?.(svg);
  if (!d) throw new Error('sin arrastre');
  for (const p of moves) d.move(p, false);
  return d.finish();
};

describe('route handles', () => {
  let st: Stage;
  const select = (index: number): void => {
    useSelection.getState().select({ kind: 'edge', index });
    paintSelection(st.svg, { kind: 'edge', index });
  };

  beforeEach(() => {
    st = stage(DOC, SVG);
  });

  afterEach(() => setActiveCanvas(undefined));

  it('draws a via handle per bend and a middle handle per span of a straight edge', () => {
    select(1);
    expect(handles(st.svg, 'rvia').map((h) => [h.getAttribute('cx'), h.getAttribute('cy')])).toEqual([['450', '100']]);
    expect(handles(st.svg, 'rmid')).toHaveLength(2);
    expect(handles(st.svg, 'rseg')).toHaveLength(0);
    expect(handles(st.svg, 'rvia')[0]?.querySelector('title')?.textContent).toBe('Arrastra para mover el quiebre (doble clic lo borra)');
  });

  it('draws a middle handle on a curved edge without bends', () => {
    select(2);
    expect(handles(st.svg, 'rmid')).toHaveLength(1);
    expect(handles(st.svg, 'rvia')).toHaveLength(0);
  });

  it('draws a slide handle on each inner ortho segment that is long enough on screen, and a bend point on the end segments', () => {
    select(0);
    const seg = handles(st.svg, 'rseg');
    expect(seg.map((h) => [h.getAttribute('cx'), h.getAttribute('cy')])).toEqual([['200', '125']]);
    expect(handles(st.svg, 'rmid').map((h) => [h.getAttribute('cx'), h.getAttribute('cy')])).toEqual([
      ['150', '25'],
      ['250', '225'],
    ]);
    st.ctm = { a: 0.1, b: 0, c: 0, d: 0.1, e: 0, f: 0 };
    select(0);
    expect(handles(st.svg, 'rseg, .rmid')).toHaveLength(0);
  });

  it('uses the routed corners from the route metadata when they match the drawn line', () => {
    const ctx: RouteContext = {
      edges: [{ id: 'e0', from: 'a', to: 'b', via: [{ x: 200, y: 120 }] }],
      leaves: { a: { x: 0, y: 0, width: 100, height: 50 }, b: { x: 300, y: 200, width: 100, height: 50 } },
      obstacles: [],
      centered: [],
    };
    const points = routeFromContext(ctx).get('e0')?.points ?? [];
    const doc: JsonObject = { ...DOC, edges: [{ from: 'a', to: 'b', via: [{ x: 200, y: 120 }] }] };
    const meta = `<metadata class="oak-route">${JSON.stringify(ctx)}</metadata>`;
    st = stage(doc, meta + box('a', [0, 0, 100, 50]) + box('b', [300, 200, 100, 50]) + edge(0, roundedPathData(points)));
    select(0);
    expect(handles(st.svg, 'rvia').map((h) => [h.getAttribute('cx'), h.getAttribute('cy')])).toEqual([['200', '120']]);
    expect(handles(st.svg, 'rseg').map((h) => [h.getAttribute('cx'), h.getAttribute('cy')])).toEqual([['200', '125']]);
  });

  it('draws nothing for a node selection', () => {
    useSelection.getState().select({ kind: 'node', ids: ['a'] });
    paintSelection(st.svg, { kind: 'node', ids: ['a'] });
    expect(handles(st.svg, 'rvia, .rmid, .rseg')).toHaveLength(0);
  });

  it('moves a bend, previews the line and stores rounded coordinates in one undo step', () => {
    select(1);
    const before = useDoc.getState().past.length;
    const begin = routePlan(st.svg, hit(st.svg, '.rvia'));
    const d = begin?.(st.svg);
    if (!d) throw new Error('sin arrastre');
    d.move({ x: 470.4, y: 130.6 }, false);
    expect(hit(st.svg, 'g.oak-edge[data-index="1"] path').getAttribute('d')).toContain('Q470 131');
    expect(d.finish()).toBe(true);
    expect(edgeAt(docNow(), 1)?.via).toEqual([{ x: 470, y: 131 }]);
    expect(useDoc.getState().past.length).toBe(before + 1);
  });

  it('restores the drawn line when a drag is cancelled', () => {
    select(1);
    const d = routePlan(st.svg, hit(st.svg, '.rvia'))?.(st.svg);
    d?.move({ x: 470, y: 130 }, false);
    d?.restore();
    expect(hit(st.svg, 'g.oak-edge[data-index="1"] path').getAttribute('d')).toBe('M400 225L450 100L500 25');
  });

  it('removes a bend dropped on the straight line between its neighbours', () => {
    select(1);
    expect(run(st.svg, hit(st.svg, '.rvia'), { x: 451, y: 124 })).toBe(true);
    expect(edgeAt(docNow(), 1)?.via).toBeUndefined();
  });

  it('removes a bend on double-click', () => {
    select(1);
    expect(partDoubleClick(st.svg, { target: hit(st.svg, '.rvia'), clientX: 450, clientY: 100 })).toBe(true);
    expect(edgeAt(docNow(), 1)?.via).toBeUndefined();
  });

  it('adds a bend by dragging a middle handle', () => {
    select(1);
    const second = handles(st.svg, 'rmid')[1];
    if (!second) throw new Error('sin asa');
    expect(run(st.svg, second, { x: 520, y: 90 })).toBe(true);
    expect(edgeAt(docNow(), 1)?.via).toEqual([
      { x: 450, y: 100 },
      { x: 520, y: 90 },
    ]);
  });

  it('slides an ortho segment and stores its two corners', () => {
    select(0);
    expect(run(st.svg, hit(st.svg, '.rseg'), { x: 240, y: 300 })).toBe(true);
    expect(edgeAt(docNow(), 0)?.via).toEqual([
      { x: 240, y: 25 },
      { x: 240, y: 225 },
    ]);
  });

  it('keeps the sides an ortho edge is drawn with when a segment slides, so it does not turn back', () => {
    select(0);
    expect(run(st.svg, hit(st.svg, '.rseg'), { x: 240, y: 300 })).toBe(true);
    expect(edgeAt(docNow(), 0)).toMatchObject({ exit: 'right', enter: 'left' });
  });

  it('keeps sides already set when a segment slides', () => {
    st = stage({ ...DOC, edges: [{ from: 'a', to: 'b', exit: 'bottom' }, ...(DOC.edges as JsonObject[]).slice(1)] }, SVG);
    select(0);
    expect(run(st.svg, hit(st.svg, '.rseg'), { x: 240, y: 300 })).toBe(true);
    expect(edgeAt(docNow(), 0)).toMatchObject({ exit: 'bottom', enter: 'left' });
  });

  it('does not change the document when a segment is dropped where it was', () => {
    select(0);
    expect(run(st.svg, hit(st.svg, '.rseg'), { x: 200, y: 160 })).toBe(false);
    expect(edgeAt(docNow(), 0)?.via).toBeUndefined();
  });

  it('drags the label of the selected edge along the line', () => {
    select(0);
    const plan = planFor(st.svg, { target: hit(st.svg, 'g.oak-elabel text'), clientX: 150, clientY: 13, shiftKey: false, altKey: false });
    expect(plan?.mode).toBe('custom');
    expect(run(st.svg, hit(st.svg, 'g.oak-elabel text'), { x: 150, y: 13 }, { x: 220, y: 125 })).toBe(true);
    expect(edgeAt(docNow(), 0)?.labelAt).toBe(0.5);
  });

  it('keeps the label of a wide line off it while it is dragged, as it is drawn', () => {
    const points = [{ x: 100, y: 25 }, { x: 300, y: 225 }];
    const wide: RouteContext = { edges: [{ id: 'e0', from: 'a', to: 'b', route: 'straight', clear: true, label: { width: 40, height: 16 }, labelAt: 0.25 }], leaves: { a: { x: 0, y: 0, width: 100, height: 50 }, b: { x: 300, y: 200, width: 100, height: 50 } }, obstacles: [], centered: ['a', 'b'] };
    const label = routeFromContext(wide).get('e0')?.label;
    st = stage({ ...DOC, edges: [{ from: 'a', to: 'b', label: 'sí', route: 'straight' }] }, `<metadata class="oak-route">${JSON.stringify(wide)}</metadata>${box('a', [0, 0, 100, 50])}${box('b', [300, 200, 100, 50])}${edge(0, roundedPathData(points, 0))}<g class="oak-elabel" data-index="0" data-x="130" data-y="5" data-w="40" data-h="16"><text>sí</text></g>`);
    select(0);
    const text = hit(st.svg, 'g.oak-elabel text');
    const drag = routePlan(st.svg, text)?.(st.svg);
    drag?.move({ x: 150, y: 13 }, false);
    drag?.move({ x: 150, y: 75 }, false);
    expect(hit(st.svg, 'g.oak-elabel').getAttribute('transform')).toBe(`translate(${(label?.x ?? 0) - 130} ${(label?.y ?? 0) - 5})`);
  });

  it('keeps the grab offset of a label grabbed off its centre', () => {
    select(0);
    expect(run(st.svg, hit(st.svg, 'g.oak-elabel text'), { x: 165, y: 18 }, { x: 235, y: 130 })).toBe(true);
    expect(edgeAt(docNow(), 0)?.labelAt).toBe(0.5);
  });

  it('previews a moved bend with the sides the router picks, so the dropped line matches', () => {
    const doc: JsonObject = { ...DOC, edges: [{ from: 'a', to: 'b', via: [{ x: 200, y: 125 }] }] };
    st = stage(doc, box('a', [0, 0, 100, 50]) + box('b', [300, 200, 100, 50]) + edge(0, 'M100 25L200 25L200 225L300 225'));
    select(0);
    const d = routePlan(st.svg, hit(st.svg, '.rvia'))?.(st.svg);
    if (!d) throw new Error('sin arrastre');
    d.move({ x: 50, y: 150 }, false);
    const ctx: RouteContext = {
      edges: [{ id: 'e0', from: 'a', to: 'b', via: [{ x: 50, y: 150 }] }],
      leaves: { a: { x: 0, y: 0, width: 100, height: 50 }, b: { x: 300, y: 200, width: 100, height: 50 } },
      obstacles: [],
      centered: [],
    };
    const routed = routeFromContext(ctx).get('e0')?.points ?? [];
    expect(routed[0]).toEqual({ x: 50, y: 50 });
    expect(hit(st.svg, 'g.oak-edge[data-index="0"] path').getAttribute('d')).toBe(roundedPathData(routed));
    expect(d.finish()).toBe(true);
    expect(edgeAt(docNow(), 0)?.via).toEqual([{ x: 50, y: 150 }]);
  });

  it('keeps a bend dropped 5 units off the line when zoomed in, and drops it when zoomed out', () => {
    st.ctm = { a: 2, b: 0, c: 0, d: 2, e: 0, f: 0 };
    select(1);
    expect(run(st.svg, hit(st.svg, '.rvia'), { x: 456, y: 124 })).toBe(true);
    expect(edgeAt(docNow(), 1)?.via).toEqual([{ x: 456, y: 124 }]);
    st = stage(DOC, SVG);
    st.ctm = { a: 0.5, b: 0, c: 0, d: 0.5, e: 0, f: 0 };
    select(1);
    expect(run(st.svg, hit(st.svg, '.rvia'), { x: 456, y: 124 })).toBe(true);
    expect(edgeAt(docNow(), 1)?.via).toBeUndefined();
  });

  it('treats a click on any end or route handle as a handle click', () => {
    select(1);
    for (const cls of ['rcn', 'rvia', 'rmid']) expect(onEdgeHandle(hit(st.svg, `.${cls}`))).toBe(true);
    select(0);
    expect(onEdgeHandle(hit(st.svg, '.rseg'))).toBe(true);
    expect(onEdgeHandle(hit(st.svg, 'g.oak-edge path'))).toBe(false);
  });

  it('reconnects an end and sets or clears its side in one undo step', () => {
    const before = useDoc.getState().past.length;
    expect(reconnectEnd(1, 'to', 'a', 'top')).toBe(true);
    expect(edgeAt(docNow(), 1)).toEqual({ from: 'b', to: 'a', route: 'straight', enter: 'top' });
    expect(useDoc.getState().past.length).toBe(before + 1);
    expect(reconnectEnd(1, 'to', 'c')).toBe(true);
    expect(edgeAt(docNow(), 1)).toEqual({ from: 'b', to: 'c', route: 'straight' });
    expect(reconnectEnd(1, 'to', 'c')).toBe(false);
  });

  it('leaves the label of an unselected edge to the click', () => {
    select(1);
    expect(routePlan(st.svg, hit(st.svg, 'g.oak-elabel text'))).toBeUndefined();
  });

  it('drops the old bends and sets the side when an end is dropped near a side of another node', () => {
    select(1);
    const d = reconnectPlan(st.svg, hit(st.svg, '.rcn[data-end="to"]'))?.(st.svg);
    if (!d) throw new Error('sin arrastre');
    d.move({ x: 50, y: 45 }, false);
    expect(d.finish()).toBe(true);
    expect(edgeAt(docNow(), 1)).toEqual({ from: 'b', to: 'a', route: 'straight', enter: 'bottom' });
  });

  it('only changes the side when an end is dropped back on its own node', () => {
    select(1);
    const d = reconnectPlan(st.svg, hit(st.svg, '.rcn[data-end="from"]'))?.(st.svg);
    d?.move({ x: 305, y: 225 }, false);
    expect(d?.finish()).toBe(true);
    expect(edgeAt(docNow(), 1)).toEqual({ from: 'b', to: 'c', route: 'straight', via: [{ x: 450, y: 100 }], exit: 'left' });
  });
});

describe('route handle look', () => {
  const ORTHO: JsonObject = { type: 'flow', nodes: [{ id: 'a' }, { id: 'd' }], edges: [{ from: 'a', to: 'd' }] };
  const ORTHO_SVG = box('a', [0, 0, 100, 50]) + box('d', [300, 0, 100, 50]) + edge(0, 'M100 25L300 25');
  let st: Stage;
  const select = (index: number): void => {
    useSelection.getState().select({ kind: 'edge', index });
    paintSelection(st.svg, { kind: 'edge', index });
  };

  afterEach(() => setActiveCanvas(undefined));

  it('puts each grip under its own mark: an invisible hit target, then the shape that is seen', () => {
    st = stage(DOC, SVG);
    select(1);
    for (const [cls, kind] of [
      ['rvia', 'via'],
      ['rmid', 'mid'],
      ['rcn', 'end'],
    ] as const) {
      for (const grip of handles(st.svg, cls)) expect(grip.nextElementSibling?.getAttribute('class')).toBe(`rm rm-${kind}`);
    }
    select(0);
    const seg = hit(st.svg, '.rseg');
    expect(seg.nextElementSibling?.querySelector('rect')?.getAttribute('transform')).toBe('rotate(90)');
  });

  it('draws the end handles last, over every route handle', () => {
    st = stage(DOC, SVG);
    select(1);
    const grips = [...st.svg.querySelectorAll('.oak-ov .rcn, .oak-ov .rvia, .oak-ov .rmid, .oak-ov .rseg')].map((g) => g.getAttribute('class'));
    expect(grips.slice(-2)).toEqual(['rcn', 'rcn']);
  });

  it('skips the middle handle of a span too short on screen', () => {
    st = stage(DOC, SVG);
    st.ctm = { a: 0.3, b: 0, c: 0, d: 0.3, e: 0, f: 0 };
    select(1);
    expect(handles(st.svg, 'rmid')).toHaveLength(0);
    expect(handles(st.svg, 'rvia')).toHaveLength(1);
  });

  it('gives a straight ortho edge a bend point; dragging it routes the line through the bend with the sides it had', () => {
    st = stage(ORTHO, ORTHO_SVG);
    select(0);
    expect(handles(st.svg, 'rmid').map((h) => [h.getAttribute('cx'), h.getAttribute('cy')])).toEqual([['200', '25']]);
    const before = useDoc.getState().past.length;
    const d = routePlan(st.svg, hit(st.svg, '.rmid'))?.(st.svg);
    if (!d) throw new Error('sin arrastre');
    d.move({ x: 200, y: 120 }, false);
    const ctx: RouteContext = {
      edges: [{ id: 'e0', from: 'a', to: 'd', via: [{ x: 200, y: 120 }], exit: 'right', enter: 'left' }],
      leaves: { a: { x: 0, y: 0, width: 100, height: 50 }, d: { x: 300, y: 0, width: 100, height: 50 } },
      obstacles: [],
      centered: [],
    };
    const routed = routeFromContext(ctx).get('e0')?.points ?? [];
    expect(hit(st.svg, 'g.oak-edge[data-index="0"] path').getAttribute('d')).toBe(roundedPathData(routed));
    expect(d.finish()).toBe(true);
    expect(edgeAt(docNow(), 0)).toEqual({ from: 'a', to: 'd', via: [{ x: 200, y: 120 }], exit: 'right', enter: 'left' });
    expect(useDoc.getState().past.length).toBe(before + 1);
  });

  it('leaves an ortho edge alone when its bend point is dropped back on the line', () => {
    st = stage(ORTHO, ORTHO_SVG);
    select(0);
    expect(run(st.svg, hit(st.svg, '.rmid'), { x: 230, y: 27 })).toBe(false);
    expect(edgeAt(docNow(), 0)).toEqual({ from: 'a', to: 'd' });
  });

  it('marks the side a dragged end would take, or the whole box when the side is left to the router', () => {
    st = stage(DOC, SVG);
    select(1);
    const d = reconnectPlan(st.svg, hit(st.svg, '.rcn[data-end="to"]'))?.(st.svg);
    if (!d) throw new Error('sin arrastre');
    d.move({ x: 50, y: 45 }, false);
    expect(handles(st.svg, 'tgt-side')).toHaveLength(1);
    expect(hit(st.svg, '.oak-ov .tgt-side').getAttribute('y1')).toBe('50');
    expect(hit(st.svg, '.oak-ov .tgt-tag').textContent).toBe('Entrada: Abajo');
    d.move({ x: 50, y: 25 }, false);
    expect(handles(st.svg, 'tgt-side')).toHaveLength(0);
    expect(handles(st.svg, 'tgt-auto')).toHaveLength(1);
    expect(hit(st.svg, '.oak-ov .tgt-tag').textContent).toBe('Entrada: automática');
    d.move({ x: 200, y: 400 }, false);
    expect(handles(st.svg, 'tgt-auto, .oak-ov .tgt-box, .oak-ov .tgt-tag')).toHaveLength(0);
    d.restore();
  });
});
