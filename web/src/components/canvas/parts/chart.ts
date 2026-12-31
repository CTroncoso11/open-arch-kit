import type { DrawLang } from 'oak-format/engine/model/kinds.js';
import type { Point } from 'oak-format/engine/model/model.js';
import { langOf } from 'oak-format/engine/size/node.js';
import {
  chartKind,
  chartPart,
  clampTo,
  freeStep,
  hasOnlyIntegers,
  isPieKind,
  isVerticalKind,
  pieAngleAt,
  pieBoundaries,
  pieStep,
  pieTotal,
  settle,
  transfer,
  valueStep,
  valuesOf,
  type ChartKind,
  type Transfer,
} from '../../../spec/parts/chart';
import { runUi } from '../../../commands/run';
import { currentDoc } from '../../../store/doc';
import { boxOf, groupOf, shape, svgUnit } from '../dom';
import { clearLayer } from '../overlay';
import type { PartDrag, PartGesture, PartPress } from './types';
import { canvasTexts } from '../../../../../src/i18n/canvas.ts';
import { CLS } from '../svg-names';

const TICK_BASELINE = 10 * 0.35;
const LABEL_GAP_PX = 8;
const HOLE = 0.6;
const FULL = Math.PI * 2;
const PIE_GRIP = 'pie:';
const POINT = /([ML])(-?[\d.]+) (-?[\d.]+)/g;
const ARC_RADIUS = /A(-?[\d.]+)[ ,]-?[\d.]+/g;

/** The value axis of a vertical chart, read from its tick labels (they carry both the pixel row and the value). */
export interface Axis {
  lo: number;
  hi: number;
  /** Value distance between two gridlines. */
  step: number;
  /** Value span of one pixel row. */
  perPx: number;
  yAt: (value: number) => number;
}

/** A number as the renderer writes it in the language of the drawing: «1.234,5» in Spanish and «1,234.5» in English. */
const WRITTEN: Readonly<Record<DrawLang, { number: RegExp; thousands: RegExp; point: string }>> = {
  es: { number: /^-?\d{1,3}(?:\.?\d{3})*(?:,\d+)?$/, thousands: /\./g, point: ',' },
  en: { number: /^-?\d{1,3}(?:,?\d{3})*(?:\.\d+)?$/, thousands: /,/g, point: '.' },
};

/** The same text is another number in the other language, so it is read in the one of the drawing. */
export function parseTick(label: string, lang: DrawLang): number | undefined {
  const { number, thousands, point } = WRITTEN[lang];
  const text = label.trim().replace('−', '-');
  return number.test(text) ? Number(text.replace(thousands, '').replace(point, '.')) : undefined;
}

export function axisOf(svg: SVGSVGElement, lang: DrawLang): Axis | undefined {
  const ticks = [...svg.querySelectorAll('text.ch-tick')].flatMap((t) => {
    const v = parseTick(t.textContent ?? '', lang);
    const y = Number(t.getAttribute('y')) - TICK_BASELINE;
    return v === undefined || !Number.isFinite(y) ? [] : [{ v, y }];
  });
  const first = ticks[0];
  const last = ticks[ticks.length - 1];
  if (!first || !last || first.v === last.v || first.y === last.y) return undefined;
  const slope = (last.v - first.v) / (last.y - first.y);
  return {
    lo: Math.min(first.v, last.v),
    hi: Math.max(first.v, last.v),
    step: Math.abs(last.v - first.v) / (ticks.length - 1),
    perPx: Math.abs(slope),
    yAt: (value) => first.y + (value - first.v) / slope,
  };
}

/** The value after dragging a mark `dy` pixels down from `from` (a smaller y is a larger value), kept inside the axis. */
/** Never below the axis floor; above the top is fine (the tallest bar grows and the axis rescales after the drop). */
export const valueAfter = (axis: Axis, from: number, dy: number): number => Math.max(axis.lo, from - dy * axis.perPx);

const kindOf = (): ChartKind | undefined => {
  const doc = currentDoc();
  return doc && chartKind(doc);
};

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** A bar or a point whose look follows the dragged value. */
interface Mark {
  x: number;
  set: (y: number) => void;
  reset: () => void;
}

function barMark(group: SVGGElement, axis: Axis): Mark | undefined {
  const rect = group.querySelector('rect');
  if (!rect) return undefined;
  const [y, height] = [rect.getAttribute('y'), rect.getAttribute('height')];
  const b = boxOf(group);
  const y0 = axis.yAt(clampTo(0, axis.lo, axis.hi));
  return {
    x: b.x + b.w / 2,
    set(at) {
      rect.setAttribute('y', String(round2(Math.min(at, y0))));
      rect.setAttribute('height', String(round2(Math.abs(y0 - at))));
    },
    reset() {
      for (const [k, v] of [['y', y], ['height', height]] as const) {
        if (v === null) rect.removeAttribute(k);
        else rect.setAttribute(k, v);
      }
    },
  };
}

/** Moves the first line vertex at (x, from) of a path; the closing baseline of an area has the same x and may share the y. */
export function moveVertex(d: string, x: number, from: number, to: number): string {
  let done = false;
  return d.replace(POINT, (all, cmd: string, px: string, py: string) => {
    if (done || Math.abs(Number(px) - x) > 0.05 || Math.abs(Number(py) - from) > 0.05) return all;
    done = true;
    return `${cmd}${px} ${round2(to)}`;
  });
}

function dotMark(svg: SVGSVGElement, group: SVGGElement, s: number): Mark | undefined {
  const dots = [...group.querySelectorAll('circle')];
  const dot = dots[0];
  if (!dot) return undefined;
  const [x, y0] = [Number(dot.getAttribute('cx')), Number(dot.getAttribute('cy'))];
  const paths = [...svg.querySelectorAll<SVGPathElement>(`g[data-path="series.${s}"] path`)].map((el) => ({ el, d: el.getAttribute('d') ?? '' }));
  return {
    x,
    set(at) {
      for (const c of dots) c.setAttribute('cy', String(round2(at)));
      for (const p of paths) p.el.setAttribute('d', moveVertex(p.d, x, y0, at));
    },
    reset() {
      for (const c of dots) c.setAttribute('cy', String(y0));
      for (const p of paths) p.el.setAttribute('d', p.d);
    },
  };
}

function caption(svg: SVGSVGElement, x: number, y: number, text: string): void {
  shape(clearLayer(svg, 'drop'), 'text', { x, y: y - LABEL_GAP_PX * svgUnit(svg), class: 'g-pct', 'text-anchor': 'middle' }).textContent = text;
}

/** Vertical drag of one bar or point: the value follows the pointer on the axis, snapped to a tenth of a gridline step (Alt: free). */
function valueDrag(svg: SVGSVGElement, press: PartPress, kind: ChartKind): PartDrag | undefined {
  const part = chartPart(press.path);
  const doc = currentDoc();
  const axis = doc && axisOf(svg, langOf(doc));
  if (part?.role !== 'value' || !doc || !axis) return undefined;
  const from = valuesOf(doc, part.s)[part.c];
  const mark = kind === 'bar' ? barMark(press.group, axis) : dotMark(svg, press.group, part.s);
  if (from === undefined || !mark) return undefined;
  const snap = valueStep(axis.step, hasOnlyIntegers(doc));
  const slack = freeStep(axis.perPx);
  let value = from;
  const clear = (): void => void clearLayer(svg, 'drop');
  return {
    move(p, free) {
      const raw = valueAfter(axis, from, p.y - press.p0.y);
      value = settle(from, raw, free ? slack : snap);
      const y = axis.yAt(clampTo(value, axis.lo, axis.hi));
      mark.set(y);
      caption(svg, mark.x, y, String(value));
    },
    finish() {
      clear();
      const to = value;
      if (to === from) return false;
      return runUi('chart_edit', { action: 'value', series: part.s, category: part.c, value: to }).changed;
    },
    restore() {
      clear();
      mark.reset();
    },
  };
}

/* ---------- Pie ---------- */

interface PieGeometry {
  cx: number;
  cy: number;
  ro: number;
  ri: number;
}

/** Centre and radii of series `s`: the centre from the pie's own box (it sits at the top of it), the radii from a slice path. */
export function pieGeometry(svg: SVGSVGElement, s: number, kind: ChartKind): PieGeometry | undefined {
  const pie = svg.querySelector(`g.ch-series[data-series="${s}"]`);
  const slice = pie?.querySelector('path.ch-slice, path.ch-empty');
  if (!pie || !slice) return undefined;
  const radii = [...(slice.getAttribute('d') ?? '').matchAll(ARC_RADIUS)].map((m) => Number(m[1]));
  const ro = radii[0];
  if (ro === undefined || !(ro > 0)) return undefined;
  const b = boxOf(pie);
  return { cx: b.x + b.w / 2, cy: b.y + ro, ro, ri: kind === 'donut' ? (radii[1] ?? ro * HOLE) : 0 };
}

const polar = (g: PieGeometry, radius: number, a: number): Point => ({ x: g.cx + radius * Math.cos(a), y: g.cy + radius * Math.sin(a) });

export function slicePath(g: PieGeometry, a0: number, a1: number): string {
  const end = Math.min(a1, a0 + FULL - 1e-3);
  const large = end - a0 > Math.PI ? 1 : 0;
  const [p0, p1, q0, q1] = [polar(g, g.ro, a0), polar(g, g.ro, end), polar(g, g.ri, a0), polar(g, g.ri, end)];
  const f = (n: number): number => round2(n);
  const outer = `M${f(p0.x)} ${f(p0.y)}A${f(g.ro)} ${f(g.ro)} 0 ${large} 1 ${f(p1.x)} ${f(p1.y)}`;
  if (g.ri <= 0) return `M${f(g.cx)} ${f(g.cy)}L${f(p0.x)} ${f(p0.y)}${outer.slice(outer.indexOf('A'))}Z`;
  return `${outer}L${f(q1.x)} ${f(q1.y)}A${f(g.ri)} ${f(g.ri)} 0 ${large} 0 ${f(q0.x)} ${f(q0.y)}Z`;
}

/** Slice paths of every drawn slice for `values`, keyed by value index. */
function sliceShapes(g: PieGeometry, values: readonly number[]): Map<number, string> {
  const total = pieTotal(values);
  const out = new Map<number, string>();
  values.forEach((v, i) => {
    if (!(v > 0) || total <= 0) return;
    const a0 = pieAngleAt(values, i);
    out.set(i, slicePath(g, a0, a0 + (v / total) * FULL));
  });
  return out;
}

const turnDiff = (a: number, b: number): number => {
  const d = (a - b) % FULL;
  return d > Math.PI ? d - FULL : d < -Math.PI ? d + FULL : d;
};

function handleAt(svg: SVGSVGElement, path: string, grip: string): Element | null {
  return [...svg.querySelectorAll(`.${CLS.overlay} [data-grip]`)].find((h) => h.getAttribute('data-path') === path && h.getAttribute('data-grip') === grip) ?? null;
}

/** Drag a boundary between two slices around the pie: the one it grows gains what the other loses (never below 0). */
function splitDrag(svg: SVGSVGElement, press: PartPress, kind: ChartKind): PartDrag | undefined {
  const part = chartPart(press.path);
  const b = Number(press.grip.slice(PIE_GRIP.length));
  const doc = currentDoc();
  const geo = part?.role === 'value' ? pieGeometry(svg, part.s, kind) : undefined;
  if (part?.role !== 'value' || !doc || !geo || !Number.isInteger(b)) return undefined;
  const values = valuesOf(doc, part.s);
  const at: Transfer = { a: part.c, b };
  const [va, vb] = [values[at.a], values[at.b]];
  const total = pieTotal(values);
  if (va === undefined || vb === undefined || !(va > 0) || !(vb > 0)) return undefined;
  const [snap, slack] = [pieStep(total, hasOnlyIntegers(doc)), freeStep(total / 1000)];
  const paths = new Map([at.a, at.b].map((i) => [i, groupOf(svg, CLS.node, `series.${part.s}.values.${i}`)?.querySelector('path.ch-slice') ?? null]));
  const originals = new Map([...paths].map(([i, el]) => [i, el?.getAttribute('d') ?? '']));
  const handle0 = handleAt(svg, press.path, press.grip);
  const spot0 = handle0 && [handle0.getAttribute('cx'), handle0.getAttribute('cy')];
  const angle = (p: Point): number => Math.atan2(p.y - geo.cy, p.x - geo.cx);
  let [last, turned] = [angle(press.p0), 0];
  let to: Transfer = { a: va, b: vb };
  return {
    move(p, free) {
      const now = angle(p);
      turned += turnDiff(now, last);
      last = now;
      to = transfer(va, vb, (turned / FULL) * total, free ? slack : snap);
      const next = values.map((v, i) => (i === at.a ? to.a : i === at.b ? to.b : v));
      const shapes = sliceShapes(geo, next);
      for (const [i, el] of paths) el?.setAttribute('d', shapes.get(i) ?? '');
      const h = handleAt(svg, press.path, press.grip);
      const spot = polar(geo, geo.ro, pieAngleAt(next, at.b));
      h?.setAttribute('cx', String(round2(spot.x)));
      h?.setAttribute('cy', String(round2(spot.y)));
    },
    finish() {
      const result = to;
      if (result.a === va) return false;
      const next = values.map((v, i) => (i === at.a ? result.a : i === at.b ? result.b : v));
      return runUi('chart_edit', { action: 'values', series: part.s, values: next }).changed;
    },
    restore() {
      for (const [i, el] of paths) el?.setAttribute('d', originals.get(i) ?? '');
      const h = handleAt(svg, press.path, press.grip);
      if (h && spot0?.[0] != null && spot0[1] != null) {
        h.setAttribute('cx', spot0[0]);
        h.setAttribute('cy', spot0[1]);
      }
    },
  };
}

/** The series a selection points into (a lone series also answers to its category labels). */
function selectedSeries(ids: readonly string[], seriesTotal: number): number | undefined {
  const parts = ids.flatMap((id) => chartPart(id) ?? []);
  const own = parts.find((p) => p.role !== 'category');
  if (own) return own.s;
  return parts.length > 0 && seriesTotal === 1 ? 0 : undefined;
}

function decorate(svg: SVGSVGElement, l: SVGGElement, ids: readonly string[]): void {
  const doc = currentDoc();
  const kind = doc && chartKind(doc);
  if (!doc || !kind || !isPieKind(kind)) return;
  const s = selectedSeries(ids, Array.isArray(doc.series) ? doc.series.length : 0);
  const geo = s === undefined ? undefined : pieGeometry(svg, s, kind);
  if (s === undefined || !geo) return;
  const values = valuesOf(doc, s);
  for (const { a, b } of pieBoundaries(values)) {
    const spot = polar(geo, geo.ro, pieAngleAt(values, b));
    const el = shape(l, 'circle', {
      cx: round2(spot.x),
      cy: round2(spot.y),
      class: 'hdl g-split',
      'data-path': `series.${s}.values.${a}`,
      'data-grip': `${PIE_GRIP}${b}`,
      style: 'cursor:grab',
    });
    shape(el, 'title', {}).textContent = canvasTexts().parts.pieSplit;
  }
}

/**
 * Bar tops and line / area points drag vertically to change their value (a tenth of a gridline step, Alt: free). On a
 * selected pie, the handle on each boundary between two slices moves value from one to the other.
 */
export const chartGesture: PartGesture = {
  grip: (group) => {
    const kind = kindOf();
    if (!kind || !isVerticalKind(kind)) return undefined;
    return chartPart(group.getAttribute('data-path') ?? '')?.role === 'value' ? '' : undefined;
  },
  start(svg, press) {
    const kind = kindOf();
    if (!kind) return undefined;
    if (isPieKind(kind)) return press.grip.startsWith(PIE_GRIP) ? splitDrag(svg, press, kind) : undefined;
    return isVerticalKind(kind) && press.grip === '' ? valueDrag(svg, press, kind) : undefined;
  },
  decorate,
};
