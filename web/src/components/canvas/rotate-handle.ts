import { normalizeAngle } from 'oak-format/engine/geometry-rotation.js';
import type { Box, JsonObject, Point } from 'oak-format/engine/model/model.js';
import { unionBox, middle } from 'oak-format/engine/model/edit/placement.js';
import { findNode, graphKind, unlocked } from 'oak-format/engine/model/ops.js';
import type { Turn, Turns } from 'oak-format/engine/render/turn.js';
import { isPiece } from '../../../../src/model/pieces.ts';
import { canvasTexts } from '../../../../src/i18n/canvas.ts';
import { runUi, type UiRunOptions } from '../../commands/run';
import { currentDoc, currentResolved } from '../../store/doc';
import { type Selection, selectionParts } from '../../store/selected';
import { useSelection } from '../../store/selection';
import { boxOf, closestIn, groupOf, isInOnePlace, outline, shape, svgUnit } from './dom';
import { turnFor } from './drawn-turn';
import { LiveRoute } from './live-route';
import { clearLayer, layer } from './overlay';
import type { PartDrag } from './parts/types';
import { cornerOf, pinsOn } from './pins';
import { activeCanvas } from './registry';
import { isArrow, isCanvasEditable, shapeEl } from './shape-dom';
import { turnable } from './trace';
import { dressOf, rotation, seen, toPage, turnedLayer, turnedOf, type Turned } from './turn';

/** Each stop of the handle and each press of the key, in degrees. */
export const TURN_STEP = 15;
/** Screen px from the box to the handle: past the "+" of a lone element, or just over several. */
export const ALONE_PX = 52;
export const GROUP_PX = 28;
const TAG_PX = 24;
const TURN = '.trn:not(.mvh)';
/** An open circle with its arrow head. */
const ICON = 'M3.6 -2.1A4.2 4.2 0 1 0 4.2 0M4.4 -4.6V-1.7H1.5';

interface Body {
  id: string;
  el: SVGGElement;
  box: Turned;
}

/** Whether the hand can turn a piece: a node, or what the look of the other drawings turns. */
const canTurn = (svg: SVGSVGElement, doc: JsonObject, id: string): boolean => (graphKind(doc) ? findNode(doc, id) !== undefined : isPiece(doc, id) && isInOnePlace(svg, id));

/** The selected elements the hand can turn: pieces that are not locked and free shapes that are not arrows. */
function bodiesOf(svg: SVGSVGElement, sel: Selection): Body[] {
  const doc = currentDoc();
  if (!doc || !isCanvasEditable()) return [];
  const { nodes, shapes } = selectionParts(sel);
  const els = [
    ...unlocked(doc, nodes).filter((id) => canTurn(svg, doc, id)).map((id) => ({ id, el: groupOf(svg, 'oak-node', id) })),
    ...shapes.map((id) => ({ id, el: shapeEl(svg, id) })).filter(({ el }) => el && !isArrow(el)),
  ];
  return els.flatMap(({ id, el }) => (el ? [{ id, el, box: turnedOf(el) }] : []));
}

const sameTurn = (bodies: readonly Body[]): number => (bodies.length === 1 ? (bodies[0]?.box.turn ?? 0) : 0);

/** Where the handle and its label go, `px` screen px over the top side of a lone element, turned with it, or over all of several. */
function overTop(bodies: readonly Body[], px: number, u: number): Point | undefined {
  const [only] = bodies;
  const box = bodies.length === 1 ? only?.box : unionBox(bodies.map((b) => seen(b.box)));
  return box && toPage({ x: box.x + box.w / 2, y: box.y - px * u }, box);
}

const reach = (bodies: readonly Body[]): number => (bodies.length === 1 ? ALONE_PX : GROUP_PX);

interface Knob {
  /** `trn` is the class of all the round handles. */
  name: string;
  icon: string;
  texts: { handle: string; hint: string };
}

export function drawKnob(parent: Element, at: Point, { name, icon, texts }: Knob): SVGElement {
  const button = shape(parent, 'g', { class: name, role: 'button', 'aria-label': texts.handle, transform: `translate(${at.x} ${at.y})` });
  const inner = shape(button, 'g', { class: 'trn-k' });
  shape(inner, 'title', {}).textContent = texts.hint;
  shape(inner, 'circle', { class: 'trn-hit', r: 12 });
  shape(inner, 'circle', { class: 'trn-dot', r: 9 });
  shape(inner, 'path', { d: icon });
  return button;
}

/** The round handle that turns the selection. */
export function drawTurnHandle(svg: SVGSVGElement, l: SVGGElement, sel: Selection): void {
  const bodies = bodiesOf(svg, sel);
  const at = overTop(bodies, reach(bodies), svgUnit(svg));
  if (at) drawKnob(l, at, { name: 'trn', icon: ICON, texts: canvasTexts().turn });
}

function turnBodies(bodies: readonly Body[], turn: { angle: number } | { by: number }, options: UiRunOptions = {}): boolean {
  return bodies.length > 0 && runUi('rotate', { ids: bodies.map((b) => b.id), ...turn }, { keepSelection: true, ...options }).changed;
}

/** Turns the selected elements `by` degrees from the keyboard; presses in a row are one undo step. */
export function turnSelection(by: number): boolean {
  const svg = activeCanvas()?.svg();
  return !!svg && turnBodies(bodiesOf(svg, useSelection.getState().selection), { by }, { mode: 'coalesce' });
}

/** Double click on the handle: everything selected goes back to 0. */
export function turnDoubleClick(svg: SVGSVGElement, target: EventTarget | null): boolean {
  if (!closestIn(target, TURN)) return false;
  turnBodies(bodiesOf(svg, useSelection.getState().selection), { angle: 0 });
  return true;
}

interface Layer {
  el: Element;
  /** Its box, as the coordinates around the layer have it: what is inside a look is still in its own place. */
  box: Box;
  transform: string | null;
}

/** An element shown at another angle before the document changes, and the way back. */
class Turning {
  private readonly layers: Layer[];

  constructor(readonly body: Body) {
    const dress = dressOf(body.el);
    this.layers = turnable(body.el).map((el) => ({ el, box: el !== dress && dress?.contains(el) ? boxOf(body.el) : body.box, transform: el.getAttribute('transform') }));
    body.el.classList.add('oak-moving');
  }

  show(angle: number): void {
    for (const { el, box, transform } of this.layers) {
      const own = rotation(box, angle);
      el.setAttribute('transform', this.body.box.turn === undefined && transform ? `${own} ${transform}` : own);
    }
  }

  /** The drawing that comes says the same: until then the element counts as turned. */
  keep(angle: number): void {
    this.body.el.classList.remove('oak-moving');
    if (angle === 0) this.body.el.removeAttribute('data-rotate');
    else this.body.el.setAttribute('data-rotate', String(angle));
  }

  restore(): void {
    this.body.el.classList.remove('oak-moving');
    for (const { el, transform } of this.layers) {
      if (transform === null) el.removeAttribute('transform');
      else el.setAttribute('transform', transform);
    }
  }
}

const bearing = (c: Point, p: Point): number => (Math.atan2(p.y - c.y, p.x - c.x) * 180) / Math.PI;
/** The short way round: -180 < a <= 180. */
const shortest = (a: number): number => {
  const n = normalizeAngle(a);
  return n > 180 ? n - 360 : n;
};
const signed = (a: number): string => `${a > 0 ? '+' : ''}${a}°`;

function turnDrag(svg: SVGSVGElement, p0: Point, repaint: (svg: SVGSVGElement, sel: Selection) => void): PartDrag | undefined {
  const sel = useSelection.getState().selection;
  const bodies = bodiesOf(svg, sel);
  const doc = currentResolved();
  const around = unionBox(bodies.map((b) => seen(b.box)));
  if (!around || !doc) return undefined;
  const pivot = middle(around);
  const from = bearing(pivot, p0);
  const base = sameTurn(bodies);
  const turning = bodies.map((b) => new Turning(b));
  const pins = pinsOn(svg, bodies.map((b) => b.id)).map((el) => ({ el, at: el.getAttribute('transform') ?? '' }));
  const route = LiveRoute.read(svg);
  const figures: Turns = {};
  for (const { id, box } of bodies) figures[id] = turnFor(doc, id, box, TURN_STEP) ?? { angle: TURN_STEP };
  const angleOf = (b: Body, by: number): number => normalizeAngle((b.box.turn ?? 0) + by);
  const l = layer(svg, 'sel');
  let by = 0;

  const draw = (): void => {
    const u = svgUnit(svg);
    const drop = clearLayer(svg, 'drop');
    const turned = bodies.map((b) => ({ ...b, box: { ...b.box, turn: angleOf(b, by) } }));
    for (const { box } of turned) outline(turnedLayer(drop, box), box, 0, 'turn-box');
    const shown = bodies.length === 1 ? turned : bodies;
    const knob = overTop(shown, reach(shown), u);
    const tag = overTop(shown, reach(shown) + TAG_PX, u);
    if (knob) shape(drop, 'circle', { cx: knob.x, cy: knob.y, class: 'turn-knob' });
    if (tag) shape(drop, 'text', { x: tag.x, y: tag.y, class: 'turn-tag' }).textContent = bodies.length === 1 ? `${normalizeAngle(base + by)}°` : signed(by);
  };
  const back = (): void => {
    l.style.visibility = '';
    clearLayer(svg, 'drop');
  };
  return {
    move(p, _free, shift = false) {
      const raw = base + shortest(bearing(pivot, p) - from);
      const step = shift ? 1 : TURN_STEP;
      by = shortest(Math.round(raw / step) * step - base);
      l.style.visibility = 'hidden';
      const turns = new Map<string, Turn | undefined>();
      for (const t of turning) {
        const angle = angleOf(t.body, by);
        t.show(angle);
        turns.set(t.body.id, angle === 0 ? undefined : { ...figures[t.body.id], angle });
        for (const pin of pins) {
          if (pin.el.getAttribute('data-on') !== t.body.id) continue;
          const at = cornerOf({ ...t.body.box, turn: angle });
          pin.el.setAttribute('transform', `translate(${at.x} ${at.y})`);
        }
      }
      route?.scheduleTurn(turns);
      draw();
    },
    finish() {
      back();
      const changed = by !== 0 && turnBodies(bodies, bodies.length === 1 ? { angle: normalizeAngle(base + by) } : { by });
      if (!changed) return false;
      route?.flush();
      for (const t of turning) t.keep(angleOf(t.body, by));
      repaint(svg, sel);
      return true;
    },
    restore() {
      back();
      for (const t of turning) t.restore();
      for (const { el, at } of pins) el.setAttribute('transform', at);
      route?.restore();
    },
  };
}

/** What a press on the handle starts. `repaint` draws the selection again around the turned elements. */
export function turnPlan(target: EventTarget | null, p0: Point, repaint: (svg: SVGSVGElement, sel: Selection) => void): ((svg: SVGSVGElement) => PartDrag | undefined) | undefined {
  return closestIn(target, TURN) ? (svg) => turnDrag(svg, p0, repaint) : undefined;
}
