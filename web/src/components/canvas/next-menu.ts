import { create } from 'zustand';
import { sidesFor, type Side } from 'oak-format/engine/model/edit/placement.js';
import type { Box, PaletteItem, Point } from 'oak-format/engine/model/model.js';
import { attachedOwner, graphKind } from 'oak-format/engine/model/ops.js';
import { findShape } from 'oak-format/engine/model/shapes.js';
import { currentDoc, useDoc } from '../../store/doc';
import type { Selection } from '../../store/selected';
import { useSelection } from '../../store/selection';
import { elementBody, elementBox } from './boxes';
import { diagramToScreen } from './coords';
import { outline, shape, svgUnit } from './dom';
import type { ScreenRect } from './InlineTextEditor';
import { nextSpot, quickAddFrom } from './node-actions';
import { activeCanvas } from './registry';
import { sidePoints } from './turn';

type InputKind = 'mouse' | 'touch' | 'keyboard';

export interface NextMenu {
  id: string;
  /** The port that the line comes from, as `box.port`. */
  port?: string | undefined;
  side: Side;
  /** Node it comes from and the ghost of the new one, in file coordinates. */
  anchor: Box;
  ghost: Box;
  /** Both boxes on screen: the menu sits beside this rectangle, never over it. */
  around: ScreenRect;
  /** The source node alone on screen: what must stay visible when both boxes do not fit. */
  node: ScreenRect;
  /** Opened by touch: the name field is not focused, so no on-screen keyboard covers the menu. */
  touch: boolean;
  serial: number;
}

interface NextMenuState {
  menu: NextMenu | undefined;
  set: (menu: NextMenu | undefined) => void;
}

export const useNextMenu = create<NextMenuState>()((set) => ({ menu: undefined, set: (menu) => set({ menu }) }));

let serial = 0;
let lastInput: InputKind = 'mouse';

/** The canvas iframe reports its own pointers here; the panel's pointers and keys are seen by the listeners below. */
export function noteInput(kind: InputKind): void {
  lastInput = kind;
}

const pointerKind = (type: string): InputKind => (type === 'touch' || type === 'pen' ? 'touch' : 'mouse');

if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', (e) => noteInput(pointerKind(e.pointerType)), true);
  window.addEventListener('keydown', () => noteInput('keyboard'), true);
}

export const noteInputFrom = (e: PointerEvent): void => noteInput(pointerKind(e.pointerType));

export function screenRect(svg: SVGSVGElement, boxes: readonly Box[]): ScreenRect | undefined {
  const m = svg.getScreenCTM();
  if (!m || boxes.length === 0) return undefined;
  const p = diagramToScreen(m, { x: Math.min(...boxes.map((b) => b.x)), y: Math.min(...boxes.map((b) => b.y)) });
  const q = diagramToScreen(m, { x: Math.max(...boxes.map((b) => b.x + b.w)), y: Math.max(...boxes.map((b) => b.y + b.h)) });
  return { left: p.x, top: p.y, width: q.x - p.x, height: q.y - p.y };
}

/** Opens "what comes next" for the "+" on `side` of `id` (or for a "+" dropped at `at`). */
export function openNextMenu(id: string, side: Side, at?: Point, port?: string): boolean {
  const canvas = activeCanvas();
  const svg = canvas?.svg();
  const anchor = elementBox(id);
  const ghost = nextSpot(id, side, at);
  const around = svg && anchor && ghost ? screenRect(svg, [anchor, ghost]) : undefined;
  const node = svg && anchor ? screenRect(svg, [anchor]) : undefined;
  if (!anchor || !ghost || !around || !node) return false;
  const doc = currentDoc();
  const kind = doc && findShape(doc, id) ? 'shape' : 'node';
  if (!isOnly(useSelection.getState().selection, id)) useSelection.getState().select({ kind, ids: [id] });
  useNextMenu.getState().set({ id, port, side, anchor, ghost, around, node, touch: lastInput === 'touch', serial: ++serial });
  canvas?.holdPage?.(ghost);
  return true;
}

/** Keyboard and inspector path: "what comes next" for the only selected element, on `side` or the diagram's reading side. */
export function openNextFromSelection(side?: Side): boolean {
  const sel = useSelection.getState().selection;
  const [id] = (sel.kind === 'node' || sel.kind === 'shape') && sel.ids.length === 1 ? sel.ids : [];
  const doc = currentDoc();
  if (id === undefined || !doc || activeCanvas()?.svg() === undefined) return false;
  if (sel.kind === 'node' ? !graphKind(doc) || attachedOwner(doc, id) !== undefined : findShape(doc, id)?.kind === 'arrow') return false;
  return openNextMenu(id, side ?? sidesFor(doc.direction)[0] ?? 'right');
}

function closeMenu(refocus: boolean, keepPage: boolean): boolean {
  if (!useNextMenu.getState().menu) return false;
  useNextMenu.getState().set(undefined);
  const canvas = activeCanvas();
  canvas?.holdPage?.(undefined, keepPage);
  if (refocus) canvas?.focus?.();
  return true;
}

/** Closes the menu; `refocus` hands the keyboard back to the canvas so arrows and Delete act on the node again. */
export function closeNextMenu(refocus = false): boolean {
  return closeMenu(refocus, false);
}

/** Creates the chosen node from the open menu and closes it; a named node hands the keyboard back to the canvas. */
export function chooseNext(item: PaletteItem | undefined, label?: string): boolean {
  const menu = useNextMenu.getState().menu;
  if (!menu) return false;
  const named = Boolean(label?.trim());
  closeMenu(named, true);
  const g = menu.ghost;
  const made = quickAddFrom(menu.id, menu.side, { item, label, port: menu.port, at: { x: g.x + g.w / 2, y: g.y + g.h / 2 } });
  if (!made) activeCanvas()?.holdPage?.(undefined);
  return made;
}

/** Keeps the menu beside its node after a pan or zoom. */
export function relayoutNextMenu(svg: SVGSVGElement): void {
  const { menu, set } = useNextMenu.getState();
  const around = menu && screenRect(svg, [menu.anchor, menu.ghost]);
  const node = menu && screenRect(svg, [menu.anchor]);
  if (menu && around && node) set({ ...menu, around, node });
}

const isOnly = (sel: Selection, id: string): boolean => (sel.kind === 'node' || sel.kind === 'shape') && sel.ids.length === 1 && sel.ids[0] === id;

const OPPOSITE: Record<Side, Side> = { top: 'bottom', right: 'left', bottom: 'top', left: 'right' };
const HEAD_PX = 8;

/** Right-angled route from the node's side to the ghost's facing side, like the diagram's own orthogonal edges. */
function ghostRoute(from: Point, to: Point, side: Side): Point[] {
  const across = side === 'left' || side === 'right';
  if (across ? from.y === to.y : from.x === to.x) return [from, to];
  if (across) {
    const mx = (from.x + to.x) / 2;
    return [from, { x: mx, y: from.y }, { x: mx, y: to.y }, to];
  }
  const my = (from.y + to.y) / 2;
  return [from, { x: from.x, y: my }, { x: to.x, y: my }, to];
}

/** Dashed ghost of the node the open menu would create, with an arrow from its node. */
export function drawNextGhost(svg: SVGSVGElement, layer: SVGGElement, sel: Selection): void {
  const menu = useNextMenu.getState().menu;
  if (!menu || !isOnly(sel, menu.id)) return;
  outline(layer, menu.ghost, 0, 'ghost next-ghost');
  const points = ghostRoute(sidePoints(elementBody(menu.id) ?? menu.anchor)[menu.side], sidePoints(menu.ghost)[OPPOSITE[menu.side]], menu.side);
  const to = points[points.length - 1];
  const prev = points[points.length - 2];
  if (!to || !prev) return;
  const len = Math.hypot(to.x - prev.x, to.y - prev.y);
  if (len < 1) return;
  const h = Math.min(HEAD_PX * svgUnit(svg), len);
  const ux = (to.x - prev.x) / len;
  const uy = (to.y - prev.y) / len;
  const base = { x: to.x - ux * h, y: to.y - uy * h };
  const line = [...points.slice(0, -1), base].map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x} ${p.y}`).join('');
  shape(layer, 'path', { d: line, class: 'wire next-ghost' });
  shape(layer, 'path', {
    d: `M${to.x} ${to.y}L${base.x - (uy * h) / 2} ${base.y + (ux * h) / 2}L${base.x + (uy * h) / 2} ${base.y - (ux * h) / 2}Z`,
    class: 'next-head next-ghost',
  });
}

useSelection.subscribe((s) => {
  const menu = useNextMenu.getState().menu;
  if (menu && !isOnly(s.selection, menu.id)) closeNextMenu();
});

useDoc.subscribe((s, prev) => {
  if (s.file !== prev.file || s.page !== prev.page) closeNextMenu();
});
