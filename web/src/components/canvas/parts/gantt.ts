import type { JsonObject, Point } from 'oak-format/engine/model/model.js';
import { isoDay } from 'oak-format/engine/render/gantt-calendar.js';
import { objects, str } from '../../../spec/parts/common';
import { TASK } from '../../../spec/parts/gantt';
import { planMarkerMove, planMove, planResize, resolveDoc, type DatePlan } from '../../../spec/parts/gantt-dates';
import { moveProblem, progressStep } from '../../../spec/parts/gantt-edits';
import { objectAt } from 'oak-format/engine/model/path.js';
import { runUi } from '../../../commands/run';
import { currentDoc } from '../../../store/doc';
import { useUi } from '../../../store/ui';
import { closestIn, groupOf, idOf, shape, svgUnit } from '../dom';
import { labelTexts, textsWithin } from '../inplace';
import { clearLayer, drawInsert, drawTarget, drawWire, layer } from '../overlay';
import { placeIn, seenBox } from '../turn';
import { Lift, partAt } from './drag';
import { bandAt, dayAt, ganttLayout, rowAt, slotAt, timelineLeft, type RowSlot, type SectionBand } from './gantt-rows';
import type { PartDrag, PartGesture, PartPress } from './types';
import { canvasTexts } from '../../../../../src/i18n/canvas.ts';
import { CLS, SEL } from '../svg-names';

const MARKER = /^markers\.\d+$/;
const EDGE_PX = 6;
const LINK_GAP_PX = 11;

type Planner = (doc: JsonObject, path: string, days: number) => DatePlan | undefined;

interface Preview {
  show: (dx: number) => void;
  drop: () => void;
  reset: () => void;
}

/** Body press moves the task or date marker; a press within EDGE_PX screen pixels of a bar's right end ('end') resizes it. */
function ganttGrip(group: SVGGElement, p: Point): string | undefined {
  if (MARKER.test(idOf(group))) return '';
  if (!TASK.test(idOf(group))) return undefined;
  if (group.hasAttribute('data-ms')) return '';
  const svg = group.ownerSVGElement;
  const b = seenBox(group);
  return Math.abs(p.x - (b.x + b.w)) <= EDGE_PX * (svg ? svgUnit(svg) : 1) ? 'end' : '';
}

function liftPreview(svg: SVGSVGElement, group: SVGGElement): Preview {
  const lift = new Lift(svg, [group]);
  return { show: (dx) => lift.shift(dx, 0), drop: () => lift.drop(), reset: () => lift.restore() };
}

function stretchPreview(group: SVGGElement): Preview | undefined {
  const bar = group.querySelector('rect');
  if (!bar) return undefined;
  const w0 = bar.getAttribute('width') ?? '0';
  return {
    show: (dx) => bar.setAttribute('width', String(Math.max(2, Number(w0) + dx))),
    drop: () => undefined,
    reset: () => bar.setAttribute('width', w0),
  };
}

/** Pointer travel → whole days, and how far the element really moves (0 when the plan would not change). */
function travel(press: PartPress, p: Point, day: number, plan: Planner): { days: number; shift: number } {
  const doc = currentDoc();
  const n = Math.round((p.x - press.p0.x) / day);
  const shift = (doc && plan(doc, press.path, n)?.shift) ?? 0;
  return { days: shift === 0 ? 0 : n, shift };
}

/** Horizontal date drags (date markers, bar resize): the preview shows where the element really lands. */
function dateDrag(press: PartPress, day: number, plan: Planner, view: Preview, commit: (days: number) => boolean): PartDrag {
  let days = 0;
  return {
    move(p) {
      const t = travel(press, p, day, plan);
      days = t.days;
      view.show(t.shift * day);
    },
    finish() {
      view.drop();
      const n = days;
      return n !== 0 && commit(n);
    },
    restore: () => view.reset(),
  };
}

/** Resizes a bar by dragging its right edge: the target end is derived from the drawn end, as planResize does. */
function resizeCommit(path: string, days: number): boolean {
  const doc = currentDoc();
  const task = doc && objectAt(doc, path);
  const res = doc && task ? resolveDoc(doc)?.get(str(task.id)) : undefined;
  if (!res) return false;
  return runUi('gantt_edit', { action: 'dates', task: path, end: isoDay(res.end - 1 + days) }).changed;
}

const taskCount = (doc: JsonObject | undefined, section: number): number => objects(objectAt(doc ?? {}, `sections.${section}`)?.tasks).length;

/** The slot under the pointer, unless it leaves the task where it is; `blocked` when the move would empty a section. */
function slotFor(layout: readonly SectionBand[], path: string, y: number): { slot?: RowSlot; blocked?: string } {
  const doc = currentDoc();
  const m = TASK.exec(path);
  const slot = slotAt(layout, y, (s) => taskCount(doc, s));
  if (!doc || !m || !slot) return {};
  const [section, index] = [Number(m[1]), Number(m[2])];
  if (slot.section === section && (slot.index === index || slot.index === index + 1)) return {};
  const blocked = moveProblem(doc, path, slot.section);
  return blocked ? { blocked } : { slot };
}

function showSlot(svg: SVGSVGElement, layout: readonly SectionBand[], slot: RowSlot | undefined): void {
  const head = layout[0]?.head;
  drawInsert(svg, slot?.line !== undefined && head ? { x1: head.x, y1: slot.line, x2: head.x + head.w, y2: slot.line } : undefined);
  drawTarget(svg, slot && slot.line === undefined ? `sections.${slot.section}` : undefined);
}

/**
 * Bar or milestone body: whole days along the timeline and, in the same gesture, to another row (any section; on a
 * section title it goes last in that section). Both changes are one undo step.
 */
function moveDrag(svg: SVGSVGElement, press: PartPress, day: number): PartDrag {
  const lift = new Lift(svg, [press.group]);
  const layout = ganttLayout(svg);
  // A bar that its look takes elsewhere still changes rows from the one that it has.
  const { toStored } = placeIn(press.group);
  let days = 0;
  let slot: RowSlot | undefined;
  let blocked: string | undefined;
  const clear = (): void => showSlot(svg, layout, undefined);
  return {
    move(p) {
      const t = travel(press, p, day, planMove);
      days = t.days;
      lift.shift(t.shift * day, p.y - press.p0.y);
      ({ slot, blocked } = slotFor(layout, press.path, toStored(p).y));
      showSlot(svg, layout, slot);
    },
    finish() {
      clear();
      lift.drop();
      if (blocked) useUi.getState().notify(blocked, 'bad');
      const [n, to] = [days, slot];
      if (n === 0 && !to) return false;
      if (to) {
        return runUi('gantt_edit', {
          action: 'move',
          task: press.path,
          section: to.section,
          index: to.index,
          ...(n !== 0 ? { shift: n } : {}),
        }).changed;
      }
      return runUi('gantt_edit', { action: 'dates', task: press.path, shift: n }).changed;
    },
    restore() {
      clear();
      lift.restore();
    },
  };
}

/** Rubber band from the link handle; dropping on another task's row toggles «depends on the pressed task». */
function linkDrag(svg: SVGSVGElement, press: PartPress): PartDrag {
  const b = seenBox(press.group);
  const from = { x: b.x + b.w + LINK_GAP_PX * svgUnit(svg), y: b.y + b.h / 2 };
  const layout = ganttLayout(svg);
  let target: string | undefined;
  return {
    move(p) {
      drawWire(svg, from, p);
      const over = partAt(svg, p, (path) => TASK.test(path));
      const path = over ? idOf(over) : rowAt(layout, p.y)?.path;
      target = path === press.path ? undefined : path;
      drawTarget(svg, target);
    },
    finish() {
      const to = target;
      return to !== undefined && runUi('gantt_edit', { action: 'link', from: press.path, to }).changed;
    },
    restore: () => undefined,
  };
}

const PCT_GAP_PX = 6;

/** The progress handle slides along the bar in steps of 5 %. */
function progressDrag(svg: SVGSVGElement, press: PartPress): PartDrag {
  const b = seenBox(press.group);
  const handle = layer(svg, 'sel').querySelector('.g-prog');
  const cx0 = handle?.getAttribute('cx') ?? '';
  let pct: number | undefined;
  return {
    move(p) {
      pct = progressStep(((p.x - b.x) / Math.max(1, b.w)) * 100);
      const x = b.x + (b.w * pct) / 100;
      handle?.setAttribute('cx', String(x));
      const l = clearLayer(svg, 'drop');
      shape(l, 'rect', { x: b.x, y: b.y, width: x - b.x, height: b.h, class: 'ghost' });
      shape(l, 'text', { x, y: b.y - PCT_GAP_PX * svgUnit(svg), class: 'g-pct', 'text-anchor': 'middle' }).textContent = `${pct} %`;
    },
    finish() {
      const value = pct;
      return value !== undefined && runUi('gantt_edit', { action: 'progress', task: press.path, pct: value }).changed;
    },
    restore: () => handle?.setAttribute('cx', cx0),
  };
}

/** Pixels per day: the pressed group's, else any dated element's (the timeline scale is shared). */
function dayWidth(svg: SVGSVGElement, group: SVGGElement): number {
  const own = Number(group.getAttribute('data-day'));
  return own > 0 ? own : Number(svg.querySelector('[data-day]')?.getAttribute('data-day'));
}

function grip(l: SVGGElement, path: string, kind: 'link' | 'progress', attrs: Record<string, string | number>, tip: string): void {
  const el = shape(l, 'circle', { ...attrs, class: `hdl ${kind === 'link' ? 'g-link' : 'g-prog'}`, 'data-path': path, 'data-grip': kind });
  shape(el, 'title', {}).textContent = tip;
}

/** Handles of a single selected task: the link circle right of it and, on bars, the progress dot under the bar. */
function decorate(svg: SVGSVGElement, l: SVGGElement, ids: readonly string[]): void {
  const path = ids.length === 1 ? ids[0] : undefined;
  const g = path !== undefined && TASK.test(path) ? groupOf(svg, CLS.node, path) : null;
  if (!g || path === undefined) return;
  const b = seenBox(g);
  const right = b.x + b.w;
  grip(l, path, 'link', { cx: right, cy: b.y + b.h / 2, style: `cx:calc(${right}px + var(--u) * ${LINK_GAP_PX}px)` }, canvasTexts().parts.ganttLink);
  if (g.hasAttribute('data-ms')) return;
  const progress = objectAt(currentDoc() ?? {}, path)?.progress;
  const pct = typeof progress === 'number' ? progressStep(progress) : 0;
  grip(l, path, 'progress', { cx: b.x + (b.w * pct) / 100, cy: b.y + b.h }, canvasTexts().parts.ganttProgress);
}

/** The small triangle of a section folds or unfolds it. */
const FOLD = '.g-fold, .g-caret';

function click(target: Element): boolean {
  const section = closestIn(target, FOLD) && closestIn(target, SEL.node);
  return section ? runUi('gantt_edit', { action: 'collapse', section: idOf(section) }).changed : false;
}

/** Double-click: an empty spot of a section's timeline adds a task on that day. */
function doubleClick(svg: SVGSVGElement, target: Element, p: Point): boolean {
  // Its two clicks have already done something.
  if (closestIn(target, FOLD)) return true;
  if (closestIn(target, `.g-load, .${CLS.overlay}, ${SEL.node}`)) return false;
  if (p.x < timelineLeft(svg)) return false;
  const band = bandAt(ganttLayout(svg), p.y);
  const day = band && dayAt(svg, p.x);
  return band !== undefined && day !== undefined && runUi('gantt_edit', { action: 'add_task', section: band.index, day }).changed;
}

/** The name of a task in the table, which is out of the group of its bar; a long one is cut there. */
function nameTexts(svg: SVGSVGElement, path: string, text: string): SVGTextElement[] {
  const row = ganttLayout(svg).flatMap((s) => s.rows).find((r) => r.path === path);
  if (!row) return [];
  const inRow = textsWithin(svg, { x: 0, y: row.top, w: timelineLeft(svg), h: row.bottom - row.top });
  const whole = labelTexts(inRow, text);
  return whole.length > 0 ? whole : inRow.slice(0, 1);
}

/**
 * Drag a bar or milestone along the timeline (whole days, weekends and holidays skipped) and to another row; drag a
 * bar's right edge to change its duration; drag a date marker to any day. The handles of a selected task draw
 * dependencies and set its progress.
 */
export const ganttGesture: PartGesture = {
  grip: (group, _target, p) => ganttGrip(group, p),
  start(svg, press) {
    if (press.grip === 'link') return linkDrag(svg, press);
    if (press.grip === 'progress') return progressDrag(svg, press);
    const day = dayWidth(svg, press.group);
    if (!(day > 0)) return undefined;
    if (MARKER.test(press.path)) {
      return dateDrag(press, day, planMarkerMove, liftPreview(svg, press.group), (n) =>
        runUi('gantt_edit', { action: 'marker', op: 'move', marker: press.path, shift: n }).changed,
      );
    }
    if (press.grip === 'end') {
      const view = stretchPreview(press.group);
      return view && dateDrag(press, day, planResize, view, (n) => resizeCommit(press.path, n));
    }
    return moveDrag(svg, press, day);
  },
  decorate,
  textsOf: nameTexts,
  textAt: (svg, p) => (p.x < timelineLeft(svg) ? rowAt(ganttLayout(svg), p.y)?.path : undefined),
  click,
  doubleClick,
};
