// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { edgeAt, findNode } from 'oak-format/engine/model/ops.js';
import { findShape, shapesOf } from 'oak-format/engine/model/shapes.js';
import { useCanvas } from '../../store/canvas';
import { useComments } from '../../store/comments';
import { useDoc } from '../../store/doc';
import { useSelection } from '../../store/selection';
import { useTools } from '../../store/tools';
import { setupDom } from '../../test/setup-dom';
import { docNow, openPartDoc } from '../inspector/parts/test-utils';
import { finishGesture, moveGesture, paintSelection, planFor, startGesture } from './gestures';
import { chooseNext, openNextMenu, useNextMenu } from './next-menu';
import { drawHandles, layer } from './overlay';
import { setActiveCanvas } from './registry';
import { overlayClick, overlayDoubleClick, overlayPlan } from './shape-gestures';
import { drawShapeSelection, shapeAt } from './shape-dom';

setupDom();

beforeEach(() => {
  if (typeof CSS === 'undefined') vi.stubGlobal('CSS', { escape: (s: string) => s });
});

const DOC: JsonObject = {
  type: 'flow',
  nodes: [{ id: 'a', label: 'A' }],
  edges: [],
  shapes: [
    { id: 's1', kind: 'rect', x: 100, y: 100, width: 80, height: 40, group: 'g' },
    { id: 's2', kind: 'text', x: 300, y: 100, text: 'Hola', group: 'g' },
    { id: 'f1', kind: 'arrow', x: 0, y: 300, x2: 200, y2: 300 },
  ],
};

const IDENTITY = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, inverse: () => IDENTITY };

function drawing(): SVGSVGElement {
  const g = (id: string, kind: string, [x, y, w, h]: readonly number[], extra = ''): string =>
    `<g class="oak-shape sh-${kind}" data-id="${id}" data-kind="${kind}" data-x="${x}" data-y="${y}" data-w="${w}" data-h="${h}"${extra}><rect class="sh-body"/></g>`;
  document.body.innerHTML =
    `<svg data-oak="flow"><g class="oak-node" data-id="a" data-x="0" data-y="0" data-w="80" data-h="40"><rect/></g><g class="oak-shapes">` +
    g('s1', 'rect', [100, 100, 80, 40], ' data-group="g"') +
    g('s2', 'text', [300, 100, 40, 20], ' data-group="g"') +
    g('f1', 'arrow', [-4, 296, 208, 8], ' data-ends="0,300,200,300"') +
    '</g></svg>';
  const svg = document.querySelector('svg');
  if (!svg) throw new Error('sin svg');
  Object.defineProperty(svg, 'getScreenCTM', { value: () => IDENTITY });
  return svg;
}

const at = (target: EventTarget | null, x: number, y: number, shiftKey = false) => ({ target, clientX: x, clientY: y, shiftKey });

function resizeGrip(svg: SVGSVGElement, id: string, handle: string): Element {
  const grip = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  grip.setAttribute('class', 'rsz');
  grip.setAttribute('data-id', id);
  grip.setAttribute('data-handle', handle);
  svg.appendChild(grip);
  return grip;
}

/** Here there is no worker to draw the diagram, so the outline of what will stay takes its place. */
async function ghostOf(svg: SVGSVGElement): Promise<{ x: number; y: number; w: number; h: number }> {
  await vi.waitFor(() => expect(svg.querySelector('.oak-ov .ov-drop .ghost')).not.toBeNull());
  const ghost = svg.querySelector('.oak-ov .ov-drop .ghost');
  if (!ghost) throw new Error('sin fantasma');
  const num = (name: string): number => Number(ghost.getAttribute(name));
  return { x: num('x'), y: num('y'), w: num('width'), h: num('height') };
}

describe('free drawing on the canvas', () => {
  beforeEach(() => openPartDoc(DOC, 'flow'));

  it('hits boxes and arrow lines', () => {
    const svg = drawing();
    expect(shapeAt(svg, { x: 120, y: 120 })?.getAttribute('data-id')).toBe('s1');
    expect(shapeAt(svg, { x: 100, y: 303 })?.getAttribute('data-id')).toBe('f1');
    expect(shapeAt(svg, { x: 100, y: 320 })).toBeUndefined();
  });

  it('a drag with the rectangle tool draws a step of the flow at that size, in one undo step, then goes back to select', () => {
    const svg = drawing();
    useTools.getState().setTool('rect');
    const drag = overlayPlan(svg, at(svg, 401, 403), { x: 401, y: 403 }, paintSelection)?.(svg);
    drag?.move({ x: 563, y: 497 }, false);
    expect(drag?.finish()).toBe(true);
    const made = findNode(docNow(), 'nueva-accion');
    expect(made).toMatchObject({ kind: 'action', w: 160, h: 96 });
    expect(docNow().positions).toMatchObject({ 'nueva-accion': { x: 400, y: 400 } });
    expect(shapesOf(docNow())).toHaveLength(shapesOf(DOC).length);
    expect(useDoc.getState().past).toHaveLength(1);
    expect(useTools.getState().tool).toBe('select');
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: ['nueva-accion'] });
  });

  it('with Alt it draws one snapped free rectangle in one undo step, then goes back to select', () => {
    const svg = drawing();
    useTools.getState().setTool('rect');
    const drag = overlayPlan(svg, { ...at(svg, 401, 403), altKey: true }, { x: 401, y: 403 }, paintSelection)?.(svg);
    drag?.move({ x: 563, y: 497 }, false);
    expect(svg.querySelector('.oak-ov .ghost')).not.toBeNull();
    expect(drag?.finish()).toBe(true);
    const made = shapesOf(docNow()).at(-1);
    expect(made).toMatchObject({ kind: 'rect', x: 400, y: 400, width: 160, height: 96 });
    expect(useDoc.getState().past).toHaveLength(1);
    expect(useTools.getState().tool).toBe('select');
    expect(useSelection.getState().selection).toEqual({ kind: 'shape', ids: [made?.id] });
  });

  it('a click with a tool makes a default-size shape; text and arrow too', () => {
    const svg = drawing();
    useTools.getState().setTool('ellipse');
    expect(overlayClick(svg, at(svg, 498, 498))).toBe(true);
    expect(shapesOf(docNow()).at(-1)).toMatchObject({ kind: 'ellipse', x: 496, y: 496, width: 120, height: 80 });
    useTools.getState().setTool('arrow');
    overlayClick(svg, at(svg, 16, 16));
    expect(shapesOf(docNow()).at(-1)).toMatchObject({ kind: 'arrow', x: 16, y: 16, x2: 176, y2: 16 });
  });

  it('a click with the text tool places a text and opens its editor at once', () => {
    const svg = drawing();
    useTools.getState().setTool('text');
    expect(overlayClick(svg, at(svg, 498, 498))).toBe(true);
    const made = shapesOf(docNow()).at(-1);
    expect(made).toMatchObject({ kind: 'text', x: 496, y: 496, text: 'Texto' });
    expect(useTools.getState().textEdit).toMatchObject({ id: made?.id, text: 'Texto', place: { rect: { left: 496, top: 496 }, zoom: 1, look: { align: 'left', valign: 'top' } } });
  });

  it('a small selected shape keeps only the bottom-right handle, so the handles do not hide it', () => {
    const svg = drawing();
    const layer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    drawShapeSelection(svg, layer, ['s2'], 1);
    expect([...layer.querySelectorAll('.rsz')].map((h) => h.getAttribute('data-handle'))).toEqual(['se']);
    layer.replaceChildren();
    drawShapeSelection(svg, layer, ['s1'], 1);
    expect(layer.querySelectorAll('.rsz')).toHaveLength(8);
  });

  it('clicking a grouped shape selects its group and dragging moves the whole group', () => {
    const svg = drawing();
    const s1 = svg.querySelector('[data-id="s1"] rect');
    expect(overlayClick(svg, at(s1, 120, 120))).toBe(true);
    expect(useSelection.getState().selection).toEqual({ kind: 'shape', ids: ['s1', 's2'] });
    const drag = overlayPlan(svg, at(s1, 120, 120), { x: 120, y: 120 }, paintSelection)?.(svg);
    drag?.move({ x: 161, y: 139 }, false);
    expect(svg.querySelector('[data-id="s2"]')?.getAttribute('transform')).toBe('translate(44 20)');
    expect(drag?.finish()).toBe(true);
    expect(findShape(docNow(), 's1')).toMatchObject({ x: 144, y: 120 });
    expect(findShape(docNow(), 's2')).toMatchObject({ x: 344, y: 120 });
    expect(useDoc.getState().past).toHaveLength(1);
  });

  it('una esquina estira libre, dibuja el fantasma en la capa drop y termina en un solo paso', async () => {
    const svg = drawing();
    const handle = resizeGrip(svg, 's1', 'se');
    const drag = overlayPlan(svg, at(handle, 180, 140), { x: 180, y: 140 }, paintSelection)?.(svg);
    drag?.move({ x: 264, y: 184 }, false);
    expect(await ghostOf(svg)).toEqual({ x: 100, y: 100, w: 164, h: 84 });
    expect(layer(svg, 'sel').style.visibility).toBe('hidden');
    const setState = vi.spyOn(useCanvas, 'setState');
    expect(drag?.finish()).toBe(true);
    expect(setState).not.toHaveBeenCalled();
    setState.mockRestore();
    expect(useCanvas.getState().nodeBoxes).toEqual({});
    expect(layer(svg, 'sel').style.visibility).toBe('');
    expect(findShape(docNow(), 's1')).toMatchObject({ x: 100, y: 100, width: 164, height: 84 });
    expect(useDoc.getState().past).toHaveLength(1);
  });

  it('Shift sobre un asa inicia el redimensionado y mantiene la proporción', async () => {
    const svg = drawing();
    const handle = resizeGrip(svg, 's1', 'se');
    const drag = overlayPlan(svg, at(handle, 180, 140, true), { x: 180, y: 140 }, paintSelection)?.(svg);
    expect(drag).toBeDefined();
    drag?.move({ x: 264, y: 184 }, false, true);
    expect(await ghostOf(svg)).toEqual({ x: 100, y: 100, w: 168, h: 84 });
    expect(drag?.finish()).toBe(true);
    expect(findShape(docNow(), 's1')).toMatchObject({ x: 100, y: 100, width: 168, height: 84 });
  });

  it('un asa lateral estira un solo eje', async () => {
    const svg = drawing();
    const handle = resizeGrip(svg, 's1', 'e');
    const drag = overlayPlan(svg, at(handle, 180, 120), { x: 180, y: 120 }, paintSelection)?.(svg);
    drag?.move({ x: 280, y: 200 }, false);
    expect(await ghostOf(svg)).toEqual({ x: 100, y: 100, w: 180, h: 40 });
    expect(drag?.finish()).toBe(true);
    expect(findShape(docNow(), 's1')).toMatchObject({ x: 100, y: 100, width: 180, height: 40 });
  });

  it('respeta el mínimo de las formas libres y limpia el fantasma al cancelar', async () => {
    const svg = drawing();
    const handle = resizeGrip(svg, 's1', 'w');
    const drag = overlayPlan(svg, at(handle, 100, 120), { x: 100, y: 120 }, paintSelection)?.(svg);
    drag?.move({ x: 176, y: 120 }, false);
    expect(await ghostOf(svg)).toEqual({ x: 172, y: 100, w: 8, h: 40 });
    drag?.restore();
    expect(svg.querySelector('.oak-ov .ov-drop .ghost')).toBeNull();
    expect(layer(svg, 'sel').style.visibility).toBe('');
    expect(findShape(docNow(), 's1')).toMatchObject({ x: 100, y: 100, width: 80, height: 40 });
    const again = overlayPlan(svg, at(handle, 100, 120), { x: 100, y: 120 }, paintSelection)?.(svg);
    again?.move({ x: 176, y: 120 }, false);
    expect(again?.finish()).toBe(true);
    expect(findShape(docNow(), 's1')).toMatchObject({ x: 172, y: 100, width: 8, height: 40 });
  });

  it('arrastrar el asa lateral de un rombo seleccionado cambia solo el ancho y no abre el menú siguiente', () => {
    openPartDoc({ type: 'flow', nodes: [{ id: 'd', kind: 'decision', label: '¿Listo?' }], edges: [] }, 'flow');
    useCanvas.getState().setBoxes({ d: { x: 100, y: 50, w: 90, h: 46 } }, {});
    document.body.innerHTML =
      '<svg data-oak="flow"><g class="oak-node" data-id="d" data-x="100" data-y="50" data-w="90" data-h="46"><path data-body d="M145 50L190 73L145 96L100 73Z"/></g></svg>';
    const svg = document.querySelector('svg');
    if (!(svg instanceof SVGElement && svg instanceof SVGSVGElement)) throw new Error('sin svg');
    Object.defineProperty(svg, 'getScreenCTM', { value: () => IDENTITY });
    paintSelection(svg, { kind: 'node', ids: ['d'] });
    drawHandles(svg, 'd');
    expect(layer(svg, 'handles').querySelectorAll('.hdl')).toHaveLength(0);
    const east = svg.querySelector('.rsz[data-handle="e"]');
    expect(east).not.toBeNull();
    if (!east) throw new Error('sin asa este');
    const plan = planFor(svg, { target: east, clientX: 190, clientY: 73, shiftKey: false, altKey: false });
    expect(plan?.mode).toBe('custom');
    if (!plan) throw new Error('sin plan');
    const gesture = startGesture(svg, plan);
    if (!gesture) throw new Error('sin gesto');
    moveGesture(svg, gesture, { target: east, clientX: 232, clientY: 73, shiftKey: false, altKey: false });
    finishGesture(svg, gesture);
    expect((docNow().nodes as JsonObject[])[0]).toMatchObject({ w: 132, h: 46 });
    expect(useDoc.getState().past).toHaveLength(1);
  });

  it('redimensiona nodos hasta lo que ocupa su texto, y el recuadro muestra lo que queda', async () => {
    openPartDoc({ type: 'flow', nodes: [{ id: 'a', label: 'A' }], edges: [] }, 'flow');
    useCanvas.getState().setBoxes({ a: { x: 0, y: 0, w: 200, h: 60 } }, {});
    const svg = drawing();
    const node = svg.querySelector('.oak-node[data-id="a"]');
    node?.setAttribute('data-w', '200');
    node?.setAttribute('data-h', '60');
    const handle = resizeGrip(svg, 'a', 'w');
    const drag = overlayPlan(svg, at(handle, 0, 20), { x: 0, y: 20 }, paintSelection)?.(svg);
    drag?.move({ x: 184, y: 60 }, false);
    expect(await ghostOf(svg)).toEqual({ x: 80, y: 0, w: 120, h: 60 });
    expect(drag?.finish()).toBe(true);
    expect((docNow().nodes as JsonObject[])[0]).toMatchObject({ w: 120, h: 60 });
  });

  it('mueve un extremo de flecha sin redimensionar', () => {
    const svg = drawing();
    const handle = resizeGrip(svg, 'f1', 'end');
    const end = overlayPlan(svg, at(handle, 200, 300), { x: 200, y: 300 }, paintSelection)?.(svg);
    end?.move({ x: 200, y: 400 }, false);
    expect(end?.finish()).toBe(true);
    expect(findShape(docNow(), 'f1')).toMatchObject({ x: 0, y: 300, x2: 200, y2: 400 });
  });

  it('the comment tool starts a comment on the element under the click', () => {
    const svg = drawing();
    useComments.setState({ author: 'Ana' });
    useTools.getState().setTool('comment');
    overlayClick(svg, at(svg.querySelector('.oak-node rect'), 20, 20));
    expect(useComments.getState().draft).toEqual({ at: { x: 20, y: 20 }, on: 'a' });
    expect(useComments.getState().open).toBe(true);
    expect(useTools.getState().tool).toBe('select');
  });

  it('a double-click goes into the group, and a click then stays inside of it', () => {
    const svg = drawing();
    const chosen = () => useSelection.getState().selection;
    overlayClick(svg, at(svg.querySelector('[data-id="s1"] rect'), 120, 120));
    expect(overlayDoubleClick(svg, { clientX: 120, clientY: 120 })).toBe(true);
    expect(chosen()).toEqual({ kind: 'shape', ids: ['s1'] });
    expect(useTools.getState().textEdit).toBeUndefined();
    overlayClick(svg, at(svg.querySelector('[data-id="s2"]'), 310, 110));
    expect(chosen()).toEqual({ kind: 'shape', ids: ['s2'] });
    const drag = overlayPlan(svg, at(svg.querySelector('[data-id="s1"] rect'), 120, 120), { x: 120, y: 120 }, paintSelection)?.(svg);
    drag?.move({ x: 160, y: 120 }, true);
    expect(drag?.finish()).toBe(true);
    expect(findShape(docNow(), 's1')).toMatchObject({ x: 140, group: 'g' });
    expect(findShape(docNow(), 's2')).toMatchObject({ x: 300, group: 'g' });
  });

  it('a double-click opens the inline text editor over the shape', () => {
    const svg = drawing();
    expect(overlayDoubleClick(svg, { clientX: 310, clientY: 110 })).toBe(true);
    expect(useTools.getState().textEdit).toMatchObject({ id: 's2', text: 'Hola', place: { rect: { left: 300, top: 100, width: 40, height: 20 } } });
  });
});

describe('joining any element', () => {
  let svg: SVGSVGElement;
  const doc = (type: string): JsonObject => ({
    ...DOC,
    type,
    shapes: [
      { id: 's1', kind: 'star', x: 100, y: 100, width: 80, height: 40 },
      { id: 's2', kind: 'text', x: 300, y: 100, text: 'Hola' },
      { id: 'f1', kind: 'arrow', x: 0, y: 300, x2: 200, y2: 300 },
    ],
  });
  const canvas = (): void =>
    setActiveCanvas({ svg: () => svg, centerPoint: () => ({ x: 0, y: 0 }), cancelGesture: () => false, reveal: () => undefined, follow: (_ids, then) => then?.(svg) });
  beforeEach(() => {
    openPartDoc(doc('flow'), 'flow');
    svg = drawing();
    document.elementFromPoint = () => null;
    useCanvas.setState({ nodeBoxes: { a: { x: 0, y: 0, w: 80, h: 40 } }, groupBoxes: {} });
    canvas();
  });
  afterEach(() => {
    setActiveCanvas(undefined);
    useNextMenu.getState().set(undefined);
  });
  const dots = (): Element[] => [...svg.querySelectorAll('.oak-ov .hdl')];
  const joins = (): JsonObject[] => shapesOf(docNow()).filter((s) => s.from !== undefined);
  const drag = (target: Element | null, from: [number, number], to: [number, number]): void => {
    const plan = planFor(svg, { ...at(target, ...from), altKey: false });
    const g = plan && startGesture(svg, plan);
    if (!g) throw new Error('sin gesto');
    moveGesture(svg, g, { ...at(null, ...to), altKey: false });
    finishGesture(svg, g);
  };

  it('a free shape has the four connection dots under the pointer, and the "+" once selected', () => {
    drawHandles(svg, 's1');
    expect(dots()).toHaveLength(4);
    paintSelection(svg, { kind: 'shape', ids: ['s1'] });
    expect(svg.querySelectorAll('.qadd')).toHaveLength(4);
    paintSelection(svg, { kind: 'shape', ids: ['f1'] });
    expect(svg.querySelectorAll('.qadd')).toHaveLength(0);
  });

  it('has them in a diagram without connections too', () => {
    svg.setAttribute('data-oak', 'gantt');
    drawHandles(svg, 's1');
    expect(dots()).toHaveLength(4);
    paintSelection(svg, { kind: 'shape', ids: ['s1'] });
    expect(svg.querySelectorAll('.qadd')).toHaveLength(4);
  });

  it('dragging a dot of a shape onto a node, or onto another shape, ties an arrow to both', () => {
    drawHandles(svg, 's1');
    drag(dots()[1] ?? null, [180, 120], [320, 110]);
    expect(joins()).toMatchObject([{ kind: 'arrow', from: 's1', to: 's2' }]);
  });

  it('the arrow tool connects what it goes from and to; over nothing its end stays loose', () => {
    useTools.getState().setTool('arrow');
    drag(svg, [120, 120], [310, 110]);
    expect(joins()).toMatchObject([{ from: 's1', to: 's2' }]);
    expect(useTools.getState().tool).toBe('select');
    useTools.getState().setTool('arrow');
    drag(svg, [120, 120], [400, 400]);
    expect(joins()[1]).toMatchObject({ from: 's1', x2: 400, y2: 400 });
    expect(joins()[1]?.to).toBeUndefined();
  });

  it('a "+" of a shape opens what comes next, and choosing adds it connected', () => {
    expect(openNextMenu('s1', 'right')).toBe(true);
    expect(useNextMenu.getState().menu).toMatchObject({ id: 's1', side: 'right' });
    expect(chooseNext({ type: 'flow', shape: 'decision' }, 'Sigue')).toBe(true);
    expect(joins()).toMatchObject([{ from: 's1', to: 'sigue' }]);
    expect(edgeAt(docNow(), 0)).toBeUndefined();
  });
});
