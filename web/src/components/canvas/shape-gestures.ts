import type { Box, Point, ShapeKind } from 'oak-format/engine/model/model.js';
import { isFixedAspect } from 'oak-format/engine/model/catalog.js';
import { isResizeHandle, resizeBox, type ResizeHandle } from '../../../../src/model/edit/resize.ts';
import { nodeResizer } from '../../../../src/size/least.ts';
import { insideGroup, MIN_SIDE, pickedWith, shapeDefaultSize } from 'oak-format/engine/model/shapes.js';
import { runUi, textAfter } from '../../commands/run';
import { startComment, useComments } from '../../store/comments';
import { currentDefinitions, currentDoc } from '../../store/doc';
import type { Selection } from '../../store/selected';
import { useSelection } from '../../store/selection';
import { useTools } from '../../store/tools';
import { boxOf, closestIn, groupOf, isElement, outline, svgUnit, toSvgPoint } from './dom';
import { seenNodeBoxes } from './boxes';
import { unionBox } from 'oak-format/engine/model/edit/placement.js';
import { connectNodes } from './actions';
import { drawnNode } from './draw-node';
import { traitsOf } from './kinds';
import { aimAt, drawAim, elementUnder, joinables, showJoinable, type Aim } from './join-aim';
import { LiveDrawing } from './live-drawing';
import { LiveRoute } from './live-route';
import { clearLayer, drawTarget, drawWire, layer } from './overlay';
import { Lift } from './parts/drag';
import type { PartDrag } from './parts/types';
import { cornerOf, pinsOn } from './pins';
import { createShape, moveShapesBy, pickShape, reachArrow, selectedShapes } from './shape-actions';
import { endsOf, isTiedArrow, resizeGripAt, shapeAt, shapeEl, shapeGroups, type ArrowEnd } from './shape-dom';
import { editShapeText } from './shape-text';
import { portNear } from './ports';
import { snap, snapMove } from './snap';
import { placeIn, seenBox, turnedLayer, turnedOf } from './turn';
import { CLS } from './svg-names';

/** Draws the selection again, around what has changed. */
type Repaint = (svg: SVGSVGElement, sel: Selection) => void;

export type BeginDrag = (svg: SVGSVGElement) => PartDrag | undefined;

interface PressLike {
  target: EventTarget | null;
  shiftKey: boolean;
  altKey?: boolean;
}

const snapPoint = (p: Point, free: boolean): Point => (free ? p : { x: snap(p.x), y: snap(p.y) });
const idOfShape = (el: Element): string => el.getAttribute('data-id') ?? '';

function preview(svg: SVGSVGElement, kind: ShapeKind, a: Point, b: Point): void {
  const l = clearLayer(svg, 'drop');
  if (kind === 'arrow') return drawWire(svg, a, b);
  outline(l, { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) }, 0, 'ghost');
}

/** How near a port a line starts from it, in screen px. */
const START_PORT_PX = 12;

/** The arrow tool: from an element to another it connects them; an end over nothing stays where it was drawn. */
function arrowDrag(svg: SVGSVGElement, p0: Point): PartDrag {
  // The drawing waits until the drag ends, so what is in it is read once.
  const all = joinables(svg);
  const under = elementUnder(svg, p0, all);
  const from = (under === undefined ? undefined : portNear(svg, under, p0, START_PORT_PX * svgUnit(svg))?.id) ?? under;
  const start = from === undefined ? snapPoint(p0, false) : p0;
  let end = start;
  let to: string | undefined;
  let aim: Aim | undefined;
  const clear = (): void => {
    for (const name of ['wire', 'drop', 'handles'] as const) clearLayer(svg, name);
  };
  const goals = from === undefined ? undefined : showJoinable(svg, from);
  return {
    move(p, free) {
      aim = from === undefined ? undefined : aimAt(svg, from, p, goals);
      const over = from === undefined ? elementUnder(svg, p, all) : aim?.id;
      to = over;
      end = to === undefined ? snapPoint(p, free) : p;
      if (from !== undefined) return drawAim(svg, from, start, end, aim);
      drawWire(svg, start, end);
      drawTarget(svg, to);
    },
    finish() {
      clear();
      if (from === undefined || to === undefined) return createShape('arrow', start, end, { ...(from ? { from } : {}), ...(to ? { to } : {}) }) !== undefined;
      useTools.getState().setTool('select');
      connectNodes(from, to, aim?.side);
      return true;
    },
    restore: clear,
  };
}

function drawDrag(svg: SVGSVGElement, kind: ShapeKind, p0: Point, loose: boolean): PartDrag {
  if (kind === 'arrow') return arrowDrag(svg, p0);
  const start = snapPoint(p0, false);
  let end = start;
  return {
    move(p, free) {
      end = snapPoint(p, free);
      preview(svg, kind, start, end);
    },
    finish() {
      clearLayer(svg, 'drop');
      return (!loose && drawnNode(svg, kind, start, end)) || createShape(kind, start, end) !== undefined;
    },
    restore: () => clearLayer(svg, 'drop'),
  };
}

/** Arrows tied by both ends go where their elements go: pressing them holds the view still and moves nothing. */
const HELD: PartDrag = { move: () => undefined, finish: () => true, restore: () => undefined };

function moveDrag(svg: SVGSVGElement, ids: string[], p0: Point): PartDrag {
  const els = ids.flatMap((id) => shapeEl(svg, id) ?? []).filter((el) => ids.length === 1 || !isTiedArrow(el));
  const box = unionBox(els.map(seenBox));
  if (!box) return HELD;
  const lift = new Lift(svg, [...els, ...pinsOn(svg, ids)]);
  const route = LiveRoute.read(svg);
  const moved = new Set(ids);
  const stored = unionBox(els.map(boxOf));
  const others = [...Object.values(seenNodeBoxes(svg)), ...shapeGroups(svg).filter((g) => !ids.includes(idOfShape(g))).map(seenBox)];
  let d: Point = { x: 0, y: 0 };
  return {
    move(p, free) {
      d = snapMove(svg, box, others, p.x - p0.x, p.y - p0.y, free, stored);
      lift.shift(d.x, d.y);
      route?.schedule(moved, d.x, d.y);
    },
    finish() {
      lift.drop();
      route?.cancel();
      if ((d.x !== 0 || d.y !== 0) && moveShapesBy(ids, d)) return true;
      route?.restore();
      return false;
    },
    restore() {
      lift.restore();
      route?.restore();
    },
  };
}

const isArrowEnd = (v: string | null | undefined): v is ArrowEnd => v === 'start' || v === 'end';

function arrowEndDrag(svg: SVGSVGElement, id: string, handle: ArrowEnd): PartDrag | undefined {
  const el = shapeEl(svg, id);
  const ends = el ? endsOf(el) : undefined;
  if (!el || !ends) return undefined;
  const sel = layer(svg, 'sel');
  const kept = { from: el.getAttribute('data-from') ?? undefined, to: el.getAttribute('data-to') ?? undefined };
  let next: { a: Point; b: Point; over: string | undefined } | undefined;
  return {
    move(p, free) {
      const under = elementUnder(svg, p);
      const over = under === (handle === 'start' ? kept.to : kept.from) ? undefined : under;
      const q = over === undefined ? snapPoint(p, free) : p;
      sel.style.visibility = 'hidden';
      next = handle === 'start' ? { a: q, b: ends.b, over } : { a: ends.a, b: q, over };
      drawWire(svg, next.a, next.b);
      drawTarget(svg, over);
    },
    finish() {
      sel.style.visibility = '';
      clearLayer(svg, 'drop');
      return next !== undefined && reachArrow(id, next.a, next.b, handle === 'start' ? { ...kept, from: next.over } : { ...kept, to: next.over });
    },
    restore() {
      sel.style.visibility = '';
      clearLayer(svg, 'drop');
    },
  };
}

interface ResizeTarget {
  kind: 'shape' | 'node';
  key: string;
  el: SVGGElement;
}

function resizeTargetOf(svg: SVGSVGElement, grip: Element): ResizeTarget | undefined {
  const path = grip.getAttribute('data-path');
  if (path !== null) {
    const el = groupOf(svg, CLS.node, path);
    return el ? { kind: 'node', key: path, el } : undefined;
  }
  const id = grip.getAttribute('data-id');
  if (id === null) return undefined;
  const shape = shapeEl(svg, id);
  if (shape) return { kind: 'shape', key: id, el: shape };
  const node = groupOf(svg, CLS.node, id);
  return node ? { kind: 'node', key: id, el: node } : undefined;
}

function resizeDrag(svg: SVGSVGElement, target: ResizeTarget, handle: ResizeHandle, repaint: Repaint): PartDrag {
  const isScaled = target.kind === 'node' && traitsOf(svg).sizing === 'scale';
  const laid = boxOf(target.el);
  const { turn } = turnedOf(target.el);
  // The hand is on the box as it is seen; the file keeps its size without the look.
  const placing = placeIn(target.el);
  // What grows with its look goes in the file as it is seen.
  const start = isScaled ? placing.toSeen(laid) : laid;
  const { toStored, toSeen } = isScaled ? { toStored: (p: Point) => p, toSeen: (b: Box) => b } : placing;
  const doc = currentDoc();
  const fixedAspect = isScaled || (target.kind === 'node' || target.kind === 'shape') && doc !== undefined && isFixedAspect(doc, target.key);
  const min = { w: MIN_SIDE, h: MIN_SIDE };
  const sized = target.kind === 'node' && !isScaled && doc !== undefined ? nodeResizer(doc, target.key, currentDefinitions()) : resizeBox;
  const sel = layer(svg, 'sel');
  const pins = pinsOn(svg, [target.key]);
  let point: Point | undefined;
  let keepRatio = false;
  let ghost: Box = start;
  const args = ({ x, y }: Point) => ({ ids: [target.key], handle, x, y, keepRatio, start });
  const showDrawn = (): void => {
    sel.style.visibility = '';
    clearLayer(svg, 'drop');
    repaint(svg, useSelection.getState().selection);
    const at = cornerOf(turnedOf(target.el));
    for (const pin of pins) pin.setAttribute('transform', `translate(${at.x} ${at.y})`);
  };
  /** Only when the drawing cannot follow the hand: the outline of what will stay. */
  const showGhost = (): void => {
    sel.style.visibility = 'hidden';
    outline(turnedLayer(clearLayer(svg, 'drop'), { ...ghost, turn }), ghost, 0, 'ghost');
  };
  const live = new LiveDrawing(svg, showDrawn, showGhost);
  return {
    move(p, free, shift = false) {
      const q = snapPoint(toStored(p), free || turn !== undefined);
      point = q;
      keepRatio = shift;
      ghost = toSeen(sized(start, handle, q, { keepRatio, fixedAspect, min, turn }));
      live.show(() => textAfter('resize', args(q)));
    },
    finish() {
      live.stop();
      sel.style.visibility = '';
      if (point === undefined) return false;
      // The selection is already this one, and the view must not move from under the hand to show all of the box.
      const { changed } = runUi('resize', args(point), { keepSelection: true });
      clearLayer(svg, 'drop');
      if (!changed) {
        live.restore();
        showDrawn();
      }
      return changed;
    },
    restore() {
      live.restore();
      showDrawn();
    },
  };
}

const isShapeTool = (tool: string): tool is ShapeKind => tool !== 'select' && tool !== 'comment';

/** Pointerdown over the free-drawing layer: draw with a shape tool, drag a resize handle, or move the shapes under the pointer. */
export function overlayPlan(svg: SVGSVGElement, e: PressLike, p: Point, repaint: Repaint): BeginDrag | undefined {
  const grip = resizeGripAt(svg, p, e.target);
  const handle = grip?.getAttribute('data-handle');
  if (grip && isArrowEnd(handle)) return (s) => arrowEndDrag(s, idOfShape(grip), handle);
  if (grip && isResizeHandle(handle))
    return (s) => {
      const target = resizeTargetOf(s, grip);
      return target && resizeDrag(s, target, handle, repaint);
    };
  const tool = useTools.getState().tool;
  if (isShapeTool(tool)) return (s) => drawDrag(s, tool, p, e.altKey === true);
  if (tool === 'comment') return undefined;
  if (e.shiftKey) return undefined;
  const hit = shapeAt(svg, p);
  if (!hit || closestIn(e.target, '.pin')) return undefined;
  const id = idOfShape(hit);
  const current = selectedShapes();
  const doc = currentDoc();
  const ids = current.includes(id) ? current : doc ? pickedWith(doc, id, current) : [id];
  return (s) => {
    if (!current.includes(id)) useSelection.getState().select({ kind: 'shape', ids });
    if (ids.length === 1 && isTiedArrow(hit)) return HELD;
    return moveDrag(s, ids, p);
  };
}

/** The diagram element under a click that a comment can point at (its spec id), if any. */
export function anchorUnder(svg: SVGSVGElement, target: EventTarget | null, p: Point): string | undefined {
  const shape = shapeAt(svg, p);
  if (shape) return idOfShape(shape);
  const el = isElement(target) ? target.closest('[data-id]') : null;
  return el && !el.closest(`.${CLS.overlay}`) ? (el.getAttribute('data-id') ?? undefined) : undefined;
}

/** A click (no drag) handled by the drawing tools, pins or shapes; false leaves it to the diagram selection. */
export function overlayClick(svg: SVGSVGElement, e: PressLike & { clientX: number; clientY: number }): boolean {
  const pin = closestIn(e.target, '.pin');
  const pinId = pin?.getAttribute('data-comment');
  if (pinId) {
    useSelection.getState().clear();
    useComments.getState().setFocus(pinId);
    return true;
  }
  const p = toSvgPoint(svg, e.clientX, e.clientY);
  if (!p) return false;
  if (resizeGripAt(svg, p, e.target)) return true;
  const tool = useTools.getState().tool;
  if (isShapeTool(tool)) {
    const at = snapPoint(p, false);
    if (!e.altKey && drawnNode(svg, tool, at)) return true;
    const made = createShape(tool, at);
    if (made !== undefined && tool === 'text') {
      const size = shapeDefaultSize('text');
      editShapeText(svg, made, { x: at.x, y: at.y, w: size.w, h: size.h });
    }
    return true;
  }
  if (tool === 'comment') {
    const on = anchorUnder(svg, e.target, p);
    startComment({ at: p, ...(on ? { on } : {}) });
    useTools.getState().setTool('select');
    return true;
  }
  const hit = shapeAt(svg, p);
  if (!hit) return false;
  pickShape(idOfShape(hit), e.shiftKey);
  return true;
}

/** Double-click on a shape: goes one step into its group when that is selected whole; else opens the inline text editor over it. */
export function overlayDoubleClick(svg: SVGSVGElement, e: { clientX: number; clientY: number }): boolean {
  const p = toSvgPoint(svg, e.clientX, e.clientY);
  const hit = p && shapeAt(svg, p);
  if (!hit) return false;
  const id = idOfShape(hit);
  const doc = currentDoc();
  const inside = doc && insideGroup(doc, id, selectedShapes());
  if (!inside) return editShapeText(svg, id, boxOf(hit));
  useSelection.getState().select({ kind: 'shape', ids: inside });
  return true;
}
