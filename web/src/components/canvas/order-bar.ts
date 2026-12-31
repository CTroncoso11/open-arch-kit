import { create } from 'zustand';
import type { Box, Point } from 'oak-format/engine/model/model.js';
import { type Selection, selectionParts } from '../../store/selected';
import { useSelection } from '../../store/selection';
import type { Tool } from '../../store/tools';
import { currentInsets, type Insets } from '../../store/ui';
import { placeEdges } from './drawn-edges';
import { edgeLine } from './edge-geometry';
import type { ScreenRect } from './InlineTextEditor';
import { screenRect } from './next-menu';
import { activeCanvas } from './registry';
import { isArrow } from './shape-dom';
import { stackIds } from './stack-actions';
import { seenBox } from './turn';
import { SEL } from './svg-names';

/** Room kept clear above the selection for the round handle that turns it and, over a lone element, for its "+" handle. */
const HANDLE_GAP = 70;
const PLAIN_GAP = 44;

interface OrderBarState {
  /** The selected elements (or the middles of the connections, when there is nothing else) on screen, in stage pixels. */
  rect: ScreenRect | undefined;
  /** A lone node or free shape: its "+" handles need more room. */
  handles: boolean;
  /** A pointer is down on the canvas (a click or a drag in progress). */
  pressing: boolean;
}

export const useOrderBar = create<OrderBarState>()(() => ({ rect: undefined, handles: false, pressing: false }));

export function setPressing(pressing: boolean): void {
  if (useOrderBar.getState().pressing !== pressing) useOrderBar.setState({ pressing });
}

const sameRect = (a: ScreenRect | undefined, b: ScreenRect | undefined): boolean =>
  a === b || (!!a && !!b && a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height);

/** The line of a connection as it is drawn, and its middle. */
export function lineMiddle(svg: SVGSVGElement, index: number): { path: SVGPathElement; at: Point } | undefined {
  const path = edgeLine(svg, index);
  if (!path || typeof path.getPointAtLength !== 'function') return undefined;
  return { path, at: path.getPointAtLength(path.getTotalLength() / 2) };
}

/** The box of a connection is mostly the elements it joins: the bar goes by the middle of its line. */
function edgeMiddles(svg: SVGSVGElement, edges: readonly number[]): Box[] {
  return edges.flatMap((index) => {
    const at = lineMiddle(svg, index)?.at;
    return at ? [{ x: at.x, y: at.y, w: 0, h: 0 }] : [];
  });
}

/** None for zones and lanes, for free arrows alone (their box is mostly what they join) nor for parts. */
function selectionRect(svg: SVGSVGElement, sel: Selection): ScreenRect | undefined {
  const chosen = new Set(stackIds(sel));
  const boxes = chosen.size === 0 ? [] : [...svg.querySelectorAll(`${SEL.node}:not([data-path]), ${SEL.shape}`)].filter((el) => chosen.has(el.getAttribute('data-id') ?? '') && !isArrow(el)).map(seenBox);
  const held = boxes.length > 0 ? boxes : edgeMiddles(svg, selectionParts(sel).edges);
  return held.length > 0 ? screenRect(svg, held) : undefined;
}

/** Keeps the bar over the selection after a selection change, a pan, a zoom or a re-render. */
export function relayoutOrderBar(svg: SVGSVGElement | undefined = activeCanvas()?.svg()): void {
  if (svg) placeEdges(svg);
  const sel = useSelection.getState().selection;
  const rect = svg ? selectionRect(svg, sel) : undefined;
  const handles = (sel.kind === 'node' || sel.kind === 'shape') && sel.ids.length === 1;
  const prev = useOrderBar.getState();
  if (!sameRect(prev.rect, rect) || prev.handles !== handles) useOrderBar.setState({ rect, handles });
}

interface BarContext {
  rect: ScreenRect | undefined;
  pressing: boolean;
  /** The person can change the diagram, or at least comment on it. */
  usable: boolean;
  tool: Tool;
  selection: Selection;
  /** The label editor, the shape text editor, the "what next" menu, the context menu or the player is open. */
  busy: boolean;
}

/** Hidden while a pointer is down or a gesture runs, while editing text or a menu is open, for who can only look, and for anything but nodes, shapes and connections. */
export const orderBarVisible = (c: BarContext): boolean =>
  c.rect !== undefined && !c.pressing && c.usable && c.tool === 'select' && !c.busy && stackIds(c.selection).length + selectionParts(c.selection).edges.length > 0;

interface BarSize {
  w: number;
  h: number;
}

const within = (value: number, min: number, max: number): number => Math.max(min, Math.min(value, max));

/**
 * Centred over the selection, below it when the top has no room, and always in the part of the canvas that nothing covers;
 * undefined when the selection is off screen.
 */
export function placeBar(rect: ScreenRect, bar: BarSize, stage: BarSize, handles: boolean, insets: Insets = currentInsets()): { left: number; top: number } | undefined {
  if (rect.left > stage.w || rect.top > stage.h || rect.left + rect.width < 0 || rect.top + rect.height < 0) return undefined;
  const gap = handles ? HANDLE_GAP : PLAIN_GAP;
  const left = within(rect.left + rect.width / 2 - bar.w / 2, insets.left, stage.w - insets.right - bar.w);
  const lowest = stage.h - insets.bottom - bar.h;
  const above = rect.top - gap - bar.h;
  const top = above >= insets.top ? above : rect.top + rect.height + gap;
  return { left, top: within(top, insets.top, lowest) };
}

useSelection.subscribe((s, prev) => {
  if (s.selection !== prev.selection) relayoutOrderBar();
});

if (typeof window !== 'undefined') {
  const release = (): void => setPressing(false);
  window.addEventListener('pointerup', release, true);
  window.addEventListener('pointercancel', release, true);
}
