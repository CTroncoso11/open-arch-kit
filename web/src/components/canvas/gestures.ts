import { applyFocusFor } from './focus-motion';
import { aimAt, drawAim, showJoinable, type Aim, type Goals } from './join-aim';
import type { Box, Container, JsonObject, Point } from 'oak-format/engine/model/model.js';
import { unionBox } from 'oak-format/engine/model/edit/placement.js';
import { GRAPHS } from 'oak-format/engine/model/graph.js';
import * as ops from 'oak-format/engine/model/ops.js';
import { runUiAll, textAfterAll, textAfterEdit } from '../../commands/run';
import { currentDoc, useDoc } from '../../store/doc';
import { nodesOnly, NO_SELECTION, type Selection, selectionParts } from '../../store/selected';
import { useSelection } from '../../store/selection';
import { useTools } from '../../store/tools';
import { connectNodes, movableRefs } from './actions';
import { allBoxes, elementBody } from './boxes';
import { boxOf, closestIn, isElement, containerAt, groupClassFor, groupOf, groups, idOf, sameContainer, svgKind, svgUnit, toSvgPoint, type PointerAt } from './dom';
import { traitsOf } from './kinds';
import { drawLive } from './live-drawing';
import { LiveRoute } from './live-route';
import { marqueeDrag } from './marquee';
import { drawNextGhost, openNextMenu } from './next-menu';
import { drawNodeResizeGrips } from './node-resize';
import { clearLayer, clearTransient, drawDrop, drawSelection, layer } from './overlay';
import { drawMoveHandle, movePlan } from './move-handle';
import { drawTurnHandle, turnPlan } from './rotate-handle';
import { gapTo, seenBox } from './turn';
import { gestureOf } from './parts';
import { pinsOn } from './pins';
import { isTooSmallToJoin, portNear, portOf, type Port } from './ports';
import { isOutlineOnly } from './player/outline-only';
import { isCanvasEditable, shapeAt, shapeGroups } from './shape-dom';
import { overlayPlan, type BeginDrag } from './shape-gestures';
import { snapMove, type Straights } from './snap';
import type { PartDrag } from './parts/types';
import { drawEdgeHandles, reconnectPlan } from './edge-handles';
import { drawPlusHandles, plusAt } from './plus-handles';
import { drawRouteHandles, facingPoint, routeDoubleClick, routePlan } from './route-handles';
import type { Lifted } from './parts/drag';
import { CLS, SEL } from './svg-names';
import { resetTransform, shifted } from './shifted';

const ZONE_GRIP = 30;

export type Plan =
  | { mode: 'connect'; from: string; p0: Point }
  | { mode: 'node'; id: string; ids: string[]; p0: Point }
  | { mode: 'zone'; id: string; p0: Point }
  | { mode: 'mixed'; p0: Point }
  | { mode: 'part'; id: string; grip: string; p0: Point }
  | { mode: 'custom'; begin: BeginDrag };

interface Drag {
  mode: 'node' | 'zone' | 'mixed';
  id: string;
  ids: string[];
  p0: Point;
  /** What moves as seen on the page, and as the document keeps it: they differ when something in it is turned. */
  box: Box;
  stored: Box | undefined;
  items: Lifted[];
  others: Box[];
  /** Where the lines to what stays are straight. */
  straights: Straights | undefined;
  moved: Set<string>;
  route: LiveRoute | undefined;
  /** The drawing of what the drop would leave, on its way while the pointer rests. */
  ahead: AbortController | undefined;
  dx: number;
  dy: number;
  p: Point | undefined;
}

interface Connect {
  mode: 'connect';
  from: string;
  p0: Point;
  aim: Aim | undefined;
  /** What it can end on: the drawing waits until the gesture ends. */
  goals?: Goals;
  p?: Point;
}

interface PartRun {
  mode: 'part';
  drag: PartDrag;
}

export type Gesture = Drag | Connect | PartRun;

interface PointerLike extends PointerAt {
  shiftKey: boolean;
  altKey: boolean;
  pointerType?: string;
}

const isSelectedZone = (sel: Selection, id: string): boolean => sel.kind === 'zone' && sel.id === id;

/** The iframe has its own realm: elements are checked by nodeType (isElement), never with instanceof. */
function partPlan(svg: SVGSVGElement, e: PointerLike, p: Point): Plan | undefined {
  const gesture = gestureOf(svg);
  if (!gesture || e.shiftKey || !isElement(e.target)) return undefined;
  const handle = closestIn(e.target, `.${CLS.overlay} [data-grip]`);
  if (handle) return { mode: 'part', id: idOf(handle), grip: handle.getAttribute('data-grip') ?? '', p0: p };
  const hit = closestIn(e.target, SEL.node);
  const group = hit && groupOf(svg, CLS.node, idOf(hit));
  if (!group) return undefined;
  const grip = gesture.grip(group, e.target, p);
  return grip === undefined ? undefined : { mode: 'part', id: idOf(group), grip, p0: p };
}

function startPart(svg: SVGSVGElement, plan: Extract<Plan, { mode: 'part' }>): Gesture | undefined {
  const group = groupOf(svg, CLS.node, plan.id);
  const selection = useSelection.getState();
  if (!group) return undefined;
  if (!nodesOnly(selection.selection).includes(plan.id)) selection.select({ kind: 'node', ids: [plan.id] });
  const drag = gestureOf(svg)?.start(svg, { path: plan.id, group, grip: plan.grip, p0: plan.p0 });
  return drag && { mode: 'part', drag };
}

/** Selection outline plus, for who can edit it here, its handles and those that the part drawing adds. */
export function paintSelection(svg: SVGSVGElement, sel: Selection): void {
  drawSelection(svg, sel);
  if (!isCanvasEditable()) return;
  drawNextGhost(svg, layer(svg, 'sel'), sel);
  if (isOutlineOnly(sel)) return;
  drawNodeResizeGrips(svg, layer(svg, 'sel'), sel);
  drawPlusHandles(svg, layer(svg, 'sel'), sel);
  drawRouteHandles(svg, layer(svg, 'sel'), sel);
  drawEdgeHandles(svg, layer(svg, 'sel'), sel);
  drawTurnHandle(svg, layer(svg, 'sel'), sel);
  drawMoveHandle(svg, layer(svg, 'sel'), sel);
  const decorate = gestureOf(svg)?.decorate;
  if (decorate && sel.kind === 'node') decorate(svg, layer(svg, 'sel'), sel.ids);
}

/** Click handled by the part drawing: something small that does one thing (select tool only). */
export const partClick = (svg: SVGSVGElement, e: PointerAt): boolean =>
  isElement(e.target) && useTools.getState().tool === 'select' && isCanvasEditable() && gestureOf(svg)?.click?.(e.target) === true;

/** Double-click handled by a bend handle or by the part drawing (select tool only). */
export function partDoubleClick(svg: SVGSVGElement, e: PointerAt): boolean {
  if (useTools.getState().tool === 'select' && routeDoubleClick(svg, e.target)) return true;
  const handler = gestureOf(svg)?.doubleClick;
  const p = toSvgPoint(svg, e.clientX, e.clientY);
  return Boolean(handler && p && isElement(e.target) && useTools.getState().tool === 'select' && handler(svg, e.target, p));
}

/** True when the press lands on something of a selection with several kinds of elements: a drag then moves all of it. */
function onMixed(svg: SVGSVGElement, e: PointerLike, p: Point): boolean {
  const sel = useSelection.getState().selection;
  const isMixed = sel.kind === 'mixed' || (sel.kind === 'several' && nodesOnly(sel).length === 0);
  if (!isMixed || e.shiftKey || useTools.getState().tool !== 'select' || !traitsOf(svg).isPlaced || closestIn(e.target, '.hdl, .pin')) return false;
  const shape = shapeAt(svg, p);
  if (shape) return sel.shapes.includes(idOf(shape));
  const node = closestIn(e.target, SEL.node);
  if (node) return sel.nodes.includes(idOf(node));
  const zone = closestIn(e.target, SEL.zone);
  return !!zone && sel.zones.includes(idOf(zone));
}

/** A selection box, for a drag that moves nothing; a finger and the comment tool pan instead. */
const boxPlan = (e: PointerLike, p: Point): Plan | undefined =>
  e.pointerType === 'touch' || useTools.getState().tool !== 'select' ? undefined : { mode: 'custom', begin: (s) => marqueeDrag(s, p, e.shiftKey) };

/** How near a port a press takes it, in screen px. */
const PRESS_PORT_PX = 7;

/** The port that a press takes: a line is drawn from it. */
function portUnder(svg: SVGSVGElement, e: PointerLike, p: Point): Port | undefined {
  const node = closestIn(e.target, SEL.node);
  if (!node || e.shiftKey || useTools.getState().tool !== 'select' || !isCanvasEditable() || isTooSmallToJoin(boxOf(node), svgUnit(svg))) return undefined;
  return portNear(svg, idOf(node), p, (closestIn(e.target, `.${CLS.port}`) ? 2 : 1) * PRESS_PORT_PX * svgUnit(svg));
}

/** Decides on pointerdown what a drag would do: move, connect, resize, or draw a selection box; undefined means "pan the view". */
export function planFor(svg: SVGSVGElement, e: PointerLike): Plan | undefined {
  const p = toSvgPoint(svg, e.clientX, e.clientY);
  if (!p) return undefined;
  const turn = turnPlan(e.target, p, paintSelection) ?? movePlan(e.target, p, paintSelection);
  if (turn) return { mode: 'custom', begin: turn };
  const plus = plusAt(e.target);
  if (plus) return { mode: 'connect', from: plus.id, p0: p };
  const route = routePlan(svg, e.target);
  if (route) return { mode: 'custom', begin: route };
  const reconnect = reconnectPlan(svg, e.target);
  if (reconnect) return { mode: 'custom', begin: reconnect };
  const handle = useTools.getState().tool === 'select' && !e.shiftKey ? closestIn(e.target, '.hdl:not([data-grip])') : null;
  if (handle) return { mode: 'connect', from: idOf(handle), p0: { x: Number(handle.getAttribute('cx')), y: Number(handle.getAttribute('cy')) } };
  const port = portUnder(svg, e, p);
  if (port) return { mode: 'connect', from: port.id, p0: port.at };
  if (onMixed(svg, e, p)) return { mode: 'mixed', p0: p };
  const begin = overlayPlan(svg, e, p, paintSelection);
  if (begin) return { mode: 'custom', begin };
  if (closestIn(e.target, '.pin')) return undefined;
  if (!traitsOf(svg).isPlaced) return partPlan(svg, e, p) ?? boxPlan(e, p);
  if (e.shiftKey) return boxPlan(e, p);
  if (closestIn(e.target, `${SEL.edge}, ${SEL.label}`)) return boxPlan(e, p);
  const sel = useSelection.getState().selection;
  const node = closestIn(e.target, SEL.node);
  if (node) {
    const id = idOf(node);
    const doc = currentDoc();
    if (!doc || ops.isLocked(doc, id)) return boxPlan(e, p);
    const current = nodesOnly(sel);
    return { mode: 'node', id, ids: ops.unlocked(doc, current.includes(id) ? current : [id]), p0: p };
  }
  const zone = closestIn(e.target, SEL.zone);
  if (zone && (p.y - boxOf(zone).y < ZONE_GRIP || isSelectedZone(sel, idOf(zone)))) return { mode: 'zone', id: idOf(zone), p0: p };
  return boxPlan(e, p);
}

export function startGesture(svg: SVGSVGElement, plan: Plan): Gesture | undefined {
  clearLayer(svg, 'handles');
  if (plan.mode === 'connect') return { ...plan, aim: undefined };
  if (plan.mode === 'part') return startPart(svg, plan);
  if (plan.mode === 'custom') {
    const drag = plan.begin(svg);
    return drag && { mode: 'part', drag };
  }
  const selection = useSelection.getState();
  let nodeIds = plan.mode === 'node' ? plan.ids : [];
  let extra: (SVGGElement | null)[] = [];
  let zoneIds: string[] = [];
  let shapeIds: string[] = [];
  let lead: (SVGGElement | null)[];
  if (plan.mode === 'mixed') {
    const doc = currentDoc();
    const sel = selectionParts(selection.selection);
    if (!doc) return undefined;
    const members = sel.zones.flatMap((id) => ops.zoneMembers(doc, id) ?? []);
    nodeIds = ops.unlocked(doc, [...new Set([...sel.nodes, ...members.flatMap((m) => m.nodes)])]);
    zoneIds = [...new Set([...sel.zones, ...members.flatMap((m) => m.zones)])];
    const shapes = shapeGroups(svg).filter((g) => sel.shapes.includes(idOf(g)));
    shapeIds = sel.shapes;
    extra = [...zoneIds.map((id) => groupOf(svg, CLS.zone, id)), ...shapes, ...pinsOn(svg, sel.shapes)];
    lead = [...nodeIds.map((id) => groupOf(svg, CLS.node, id)), ...zoneIds.map((id) => groupOf(svg, CLS.zone, id)), ...shapes];
  } else if (plan.mode === 'zone') {
    const doc = currentDoc();
    const members = doc && ops.zoneMembers(doc, plan.id);
    if (!members) return undefined;
    nodeIds = ops.unlocked(doc, members.nodes);
    zoneIds = [plan.id, ...members.zones];
    extra = zoneIds.map((id) => groupOf(svg, CLS.zone, id));
    lead = [groupOf(svg, CLS.zone, plan.id)];
    if (!isSelectedZone(selection.selection, plan.id)) selection.select({ kind: 'zone', id: plan.id });
  } else {
    if (!nodesOnly(selection.selection).includes(plan.id)) selection.select({ kind: 'node', ids: plan.ids });
    lead = [groupOf(svg, CLS.node, plan.id)];
  }
  const led = lead.filter((el) => el !== null);
  const box = unionBox(led.map(seenBox));
  if (!box) return undefined;
  const moving = new Set(nodeIds);
  const items = [...nodeIds.map((id) => groupOf(svg, CLS.node, id)), ...extra, ...pinsOn(svg, [...nodeIds, ...zoneIds])]
    .filter((el): el is SVGGElement => el !== null)
    .map((el) => ({ el, transform: el.getAttribute('transform') }));
  for (const it of items) it.el.classList.add(CLS.moving);
  const moved = new Set([...nodeIds, ...zoneIds, ...shapeIds]);
  const route = LiveRoute.read(svg);
  return {
    mode: plan.mode,
    id: plan.mode === 'mixed' ? '' : plan.id,
    ids: plan.mode === 'node' ? plan.ids : [],
    p0: plan.p0,
    box,
    stored: unionBox(led.map(boxOf)),
    items,
    others: groups(svg, CLS.node)
      .filter((el) => !moving.has(idOf(el)))
      .map(seenBox),
    moved,
    route,
    ahead: undefined,
    straights: route?.straights(moved),
    dx: 0,
    dy: 0,
    p: undefined,
  };
}

/** `p`: where the pointer is in the drawing, for who has read it already. */
export function moveGesture(svg: SVGSVGElement, g: Gesture, e: PointerLike, p = toSvgPoint(svg, e.clientX, e.clientY)): void {
  if (!p) return;
  if (g.mode === 'part') return g.drag.move(p, e.altKey, e.shiftKey);
  if (g.mode === 'connect') {
    if (!g.p) {
      applyFocusFor(svg, NO_SELECTION);
      g.goals = showJoinable(svg, g.from);
    }
    g.p = p;
    g.aim = aimAt(svg, g.from, p, g.goals);
    drawAim(svg, g.from, g.p0, p, g.aim);
    return;
  }
  const d = snapMove(svg, g.box, g.others, p.x - g.p0.x, p.y - g.p0.y, e.altKey, g.stored, g.straights);
  const isSame = d.x === g.dx && d.y === g.dy;
  g.dx = d.x;
  g.dy = d.y;
  g.p = p;
  for (const it of g.items) it.el.setAttribute('transform', shifted(it.transform, d.x, d.y));
  layer(svg, 'sel').setAttribute('transform', shifted(null, d.x, d.y));
  // A hand that rests still trembles: its lines stay.
  if (!isSame) {
    g.ahead?.abort();
    g.route?.schedule(g.moved, d.x, d.y, () => void showDrop(svg, g));
  }
  if (canLand(svg, g)) drawDrop(svg, p, groupClassFor(svg), g.moved);
}

export function restoreGesture(svg: SVGSVGElement, g: Gesture): void {
  clearTransient(svg);
  if (g.mode === 'part') return g.drag.restore();
  if (g.mode === 'connect') {
    clearLayer(svg, 'handles');
    applyFocusFor(svg, useSelection.getState().selection);
    return;
  }
  for (const it of g.items) {
    it.el.classList.remove(CLS.moving);
    resetTransform(it.el, it.transform);
  }
  g.ahead?.abort();
  g.route?.restore();
  layer(svg, 'sel').removeAttribute('transform');
}

/** Whether what is dragged can go into another container: zones only where one can hold another. */
function canLand(svg: SVGSVGElement, g: Drag): boolean {
  if (g.mode === 'node') return true;
  const { container } = GRAPHS[svgKind(svg)];
  if (g.mode === 'zone') return container === 'zone';
  const { nodes, zones } = selectionParts(useSelection.getState().selection);
  return nodes.length + zones.length > 0 && (zones.length === 0 || container === 'zone');
}

/** The container where the drag ends; undefined when nothing changes its container there. */
function landing(svg: SVGSVGElement, g: Drag): Container | undefined {
  const doc = currentDoc();
  if (!g.p || !doc || !canLand(svg, g)) return undefined;
  const at = containerAt(svg, g.p, false, g.moved);
  if (at.kind === 'root' && GRAPHS[svgKind(svg)].container === 'lane') return undefined;
  if (g.mode === 'zone') return sameContainer(ops.zoneContainer(doc, g.id), at) ? undefined : at;
  if (g.mode === 'node') return g.ids.some((id) => !sameContainer(ops.containerOf(doc, id), at)) ? at : undefined;
  // Several kinds of things can come from several containers: they keep them until the pointer leaves the one where it started.
  return sameContainer(containerAt(svg, g.p0, false, g.moved), at) ? undefined : at;
}

/** What a drag does when it ends: commands, or an edit that leaves the other nodes where they are drawn. */
type Drop = { calls: { name: string; args: unknown }[]; keepSelection: boolean } | { edit: (doc: JsonObject) => JsonObject; boxes: Record<string, Box> };

function dropOf(svg: SVGSVGElement, g: Drag): Drop | undefined {
  const { selection } = useSelection.getState();
  const target = landing(svg, g);
  const into = target && (target.kind === 'root' ? 'root' : target.id);
  const isMoved = g.dx !== 0 || g.dy !== 0;
  if (g.mode === 'mixed') {
    if (!isMoved) return undefined;
    const doc = currentDoc();
    const { nodes, zones } = selectionParts(selection);
    // The note of a state goes with its state.
    const landed = into === undefined || !doc ? [] : [...nodes.filter((id) => ops.findNode(doc, id)), ...zones];
    const nudge = { name: 'nudge', args: { ids: movableRefs(selection), dx: g.dx, dy: g.dy } };
    return { calls: landed.length === 0 ? [nudge] : [nudge, { name: 'reparent', args: { ids: landed, into } }], keepSelection: true };
  }
  if (into !== undefined) return { calls: [{ name: 'reparent', args: { ids: g.mode === 'zone' ? [g.id] : g.ids, into, dx: g.dx, dy: g.dy } }], keepSelection: selection.kind === 'several' };
  if (!isMoved) return undefined;
  const boxes = allBoxes();
  const edit = (doc: JsonObject): JsonObject => {
    const next = ops.pinAll(doc, boxes);
    if (g.mode === 'zone') return ops.moveZone(next, g.id, { x: g.dx, y: g.dy }, boxes);
    const to: Record<string, Point> = {};
    for (const id of g.ids) {
      const b = boxes[id];
      if (b) to[id] = { x: Math.round(b.x + g.dx), y: Math.round(b.y + g.dy) };
    }
    return ops.moveNodes(next, to);
  };
  return { edit, boxes };
}

function commitDrag(svg: SVGSVGElement, g: Drag): boolean {
  const drop = dropOf(svg, g);
  if (!drop) return false;
  return 'calls' in drop ? runUiAll(drop.calls, { keepSelection: drop.keepSelection }).changed : useDoc.getState().edit(drop.edit, 'push', drop.boxes);
}

/** Whether the nodes of another drawing are where the drag shows them: a change of zone can lay the diagram out again. */
function isWhereSeen(svg: SVGSVGElement, g: Drag, next: SVGSVGElement): boolean {
  const near = (a: number, b: number): boolean => Math.abs(a - b) <= 1;
  return groups(svg, CLS.node).every((el) => {
    const other = groupOf(next, CLS.node, idOf(el));
    if (!other) return false;
    const [b, to] = [boxOf(el), boxOf(other)];
    const isMoved = g.moved.has(idOf(el));
    return near(b.x + (isMoved ? g.dx : 0), to.x) && near(b.y + (isMoved ? g.dy : 0), to.y);
  });
}

/** While the pointer rests, the worker draws what the drop would leave, and its lines are seen here: then the drop changes none. */
async function showDrop(svg: SVGSVGElement, g: Drag): Promise<void> {
  if (g.dx === 0 && g.dy === 0) return g.route?.restore();
  const drop = dropOf(svg, g);
  const text = drop && ('calls' in drop ? textAfterAll(drop.calls) : textAfterEdit(drop.edit));
  if (text === undefined) return;
  const ahead = new AbortController();
  g.ahead = ahead;
  const next = await drawLive(text, ahead.signal);
  if (next && !ahead.signal.aborted && isWhereSeen(svg, g, next)) g.route?.showLines(next);
}

const MIN_DROP_PX = 24;

/** A connection dropped on empty canvas, away from its node: "what comes next" with the new node centred there. */
function openNextAt(svg: SVGSVGElement, from: string, p: Point): void {
  const port = portOf(svg, from);
  const id = port?.box ?? from;
  const box = elementBody(id);
  if (box && gapTo(box, p) >= MIN_DROP_PX * svgUnit(svg)) openNextMenu(id, facingPoint(box, p), p, port?.id);
}

export function finishGesture(svg: SVGSVGElement, g: Gesture): void {
  clearTransient(svg);
  if (g.mode === 'part') {
    if (!g.drag.finish()) g.drag.restore();
    return;
  }
  if (g.mode === 'connect') {
    clearLayer(svg, 'handles');
    applyFocusFor(svg, useSelection.getState().selection);
    if (g.aim) connectNodes(g.from, g.aim.id, g.aim.side);
    else if (g.p) openNextAt(svg, g.from, g.p);
    return;
  }
  for (const it of g.items) it.el.classList.remove(CLS.moving);
  g.ahead?.abort();
  g.route?.cancel();
  if (!commitDrag(svg, g)) restoreGesture(svg, g);
}
