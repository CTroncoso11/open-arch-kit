// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { readDiagram } from 'oak-format/engine/read-diagram.js';
import { renderDiagram } from 'oak-format/engine/render/index.js';
import { setupDom } from '../../../test/setup-dom';
import { docNow, openPartDoc } from '../../inspector/parts/test-utils';
import { groupOf } from '../dom';
import { layer } from '../overlay';
import { axisOf, chartGesture, moveVertex, parseTick, pieGeometry, slicePath, valueAfter } from './chart';
import type { PartPress } from './types';

setupDom();

beforeEach(() => {
  if (typeof CSS === 'undefined') vi.stubGlobal('CSS', { escape: (s: string) => s });
});

const BARS: JsonObject = { type: 'chart', kind: 'bar', categories: ['A', 'B'], series: [{ name: 'S', values: [40, 80] }] };
const LINES: JsonObject = { type: 'chart', kind: 'area', categories: ['A', 'B', 'C'], series: [{ name: 'S', values: [0, 40, 80] }] };
const PIE: JsonObject = { type: 'chart', kind: 'pie', categories: ['A', 'B', 'C'], series: [{ name: 'S', values: [50, 30, 20] }] };

/** Ticks 0..100 every 20 on rows 300..100 (2 px per unit), as the renderer writes them (label baseline = row + 3.5). */
const TICKS = [0, 20, 40, 60, 80, 100].map((v) => `<text class="ch-tick" x="8" y="${300 - v * 2 + 3.5}" text-anchor="end">${v}</text>`).join('');

const node = (path: string, [x, y, w, h]: readonly number[], inner: string): string =>
  `<g class="oak-node" data-path="${path}" data-x="${x}" data-y="${y}" data-w="${w}" data-h="${h}">${inner}</g>`;

function mount(kind: string, body: string): SVGSVGElement {
  document.body.innerHTML = `<svg data-oak="chart">${body}</svg>`;
  const svg = document.querySelector('svg');
  if (!svg) throw new Error('sin svg');
  Object.defineProperty(svg, 'getScreenCTM', { value: () => null });
  svg.setAttribute('data-kind', kind);
  return svg;
}

const bars = (): SVGSVGElement =>
  mount('bar', TICKS + node('series.0.values.0', [20, 220, 30, 80], '<rect class="ch-bar" x="20" y="220" width="30" height="80"/>') + node('series.0.values.1', [80, 140, 30, 160], '<rect class="ch-bar" x="80" y="140" width="30" height="160"/>'));

function press(svg: SVGSVGElement, path: string, grip = '', p0 = { x: 30, y: 250 }): PartPress {
  const group = groupOf(svg, 'oak-node', path);
  if (!group) throw new Error(path);
  return { path, group, grip, p0 };
}

describe('axis', () => {
  it('reads the scale from the tick labels', () => {
    const axis = axisOf(bars(), 'es');
    expect(axis).toMatchObject({ lo: 0, hi: 100, step: 20, perPx: 0.5 });
    expect(axis?.yAt(40)).toBeCloseTo(220);
    expect(axis?.yAt(100)).toBeCloseTo(100);
  });

  it('parses the numbers of each language and the minus sign', () => {
    expect(parseTick('1.234,5', 'es')).toBe(1234.5);
    expect(parseTick('1,234.5', 'en')).toBe(1234.5);
    expect(parseTick('0,2', 'es')).toBe(0.2);
    expect(parseTick('0.2', 'en')).toBe(0.2);
    expect(parseTick('4.000', 'es')).toBe(4000);
    expect(parseTick('4,000', 'en')).toBe(4000);
    expect(parseTick('1.234', 'en')).toBe(1.234);
    expect(parseTick('−3', 'es')).toBe(-3);
    expect(parseTick('−1,250', 'en')).toBe(-1250);
    expect(parseTick('Chile', 'es')).toBeUndefined();
    expect(parseTick('0.2', 'es')).toBeUndefined();
  });

  it.each([
    [0, 4000, '4.000', '4,000'],
    [0.2, 1, '1,0', '1.0'],
  ])('writes the same value in both languages when a point of a drawing is dragged', async (value, top, es, en) => {
    const dragged = async (lang: 'es' | 'en'): Promise<unknown> => {
      const doc: JsonObject = { type: 'chart', kind: 'line', lang, categories: ['A', 'B'], series: [{ name: 'S', values: [value, top] }] };
      openPartDoc(doc, 'chart');
      const drawn = await renderDiagram(readDiagram(doc).spec, { editor: true });
      document.body.innerHTML = drawn.svg;
      const svg = document.querySelector('svg');
      if (!svg) throw new Error('no drawing');
      Object.defineProperty(svg, 'getScreenCTM', { value: () => null });
      expect([...svg.querySelectorAll('text.ch-tick')].map((t) => t.textContent)).toContain(lang === 'es' ? es : en);
      const axis = axisOf(svg, lang);
      expect(axis).toMatchObject({ lo: 0, hi: top });
      const drag = chartGesture.start(svg, press(svg, 'series.0.values.0'));
      drag?.move({ x: 30, y: 220 }, false);
      expect(drag?.finish()).toBe(true);
      return getAt(docNow(), 'series.0.values.0');
    };
    const [inSpanish, inEnglish] = [await dragged('es'), await dragged('en')];
    expect(inEnglish).toBe(inSpanish);
    expect(inEnglish).toBeGreaterThan(value);
    expect(inEnglish).toBeLessThan(top);
  });

  it('maps pointer travel to a value above the axis floor', () => {
    const axis = axisOf(bars(), 'es');
    if (!axis) throw new Error('sin eje');
    expect(valueAfter(axis, 40, -40)).toBe(60);
    expect(valueAfter(axis, 40, 40)).toBe(20);
    expect(valueAfter(axis, 40, -1000)).toBe(540);
    expect(valueAfter(axis, 40, 1000)).toBe(0);
  });
});

describe('bar drag', () => {
  it('grips values of bar, line and area charts only', () => {
    openPartDoc(BARS, 'chart');
    const svg = bars();
    expect(chartGesture.grip(press(svg, 'series.0.values.0').group, svg, { x: 0, y: 0 })).toBe('');
    openPartDoc(PIE, 'chart');
    expect(chartGesture.grip(press(svg, 'series.0.values.0').group, svg, { x: 0, y: 0 })).toBeUndefined();
  });

  it('previews the new height, snaps to a step and writes an integer', () => {
    openPartDoc(BARS, 'chart');
    const svg = bars();
    const p = press(svg, 'series.0.values.0');
    const drag = chartGesture.start(svg, p);
    drag?.move({ x: 30, y: 210.6 }, false);
    const rect = p.group.querySelector('rect');
    expect(rect?.getAttribute('y')).toBe('180');
    expect(rect?.getAttribute('height')).toBe('120');
    expect(drag?.finish()).toBe(true);
    expect(getAt(docNow(), 'series.0.values.0')).toBe(60);
  });

  it('Alt moves in free steps', () => {
    openPartDoc(BARS, 'chart');
    const svg = bars();
    const drag = chartGesture.start(svg, press(svg, 'series.0.values.0'));
    drag?.move({ x: 30, y: 209 }, true);
    expect(drag?.finish()).toBe(true);
    expect(getAt(docNow(), 'series.0.values.0')).toBe(60.5);
  });

  it('keeps the value on a tiny move and restores on cancel', () => {
    openPartDoc(BARS, 'chart');
    const svg = bars();
    const p = press(svg, 'series.0.values.0');
    const drag = chartGesture.start(svg, p);
    drag?.move({ x: 30, y: 100 }, false);
    expect(p.group.querySelector('rect')?.getAttribute('height')).toBe('200');
    drag?.restore();
    expect(p.group.querySelector('rect')?.getAttribute('y')).toBe('220');
    expect(p.group.querySelector('rect')?.getAttribute('height')).toBe('80');
    const idle = chartGesture.start(svg, p);
    idle?.move({ x: 30, y: 251 }, false);
    expect(idle?.finish()).toBe(false);
    expect(getAt(docNow(), 'series.0.values.0')).toBe(40);
  });

  it('moves a line vertex and the dot together', () => {
    openPartDoc(LINES, 'chart');
    const dot = (x: number, y: number, i: number): string => node(`series.0.values.${i}`, [x - 7, y - 7, 14, 14], `<circle class="ch-dot" cx="${x}" cy="${y}" r="3.5"/>`);
    const svg = mount(
      'area',
      TICKS +
        node('series.0', [10, 140, 100, 160], '<path class="ch-area" d="M10 300L60 220L110 140L110 300L10 300Z"/>') +
        dot(10, 300, 0) +
        dot(60, 220, 1) +
        dot(110, 140, 2),
    );
    const drag = chartGesture.start(svg, press(svg, 'series.0.values.1', '', { x: 60, y: 220 }));
    drag?.move({ x: 60, y: 180 }, false);
    expect(groupOf(svg, 'oak-node', 'series.0.values.1')?.querySelector('circle')?.getAttribute('cy')).toBe('180');
    expect(svg.querySelector('.ch-area')?.getAttribute('d')).toBe('M10 300L60 180L110 140L110 300L10 300Z');
    drag?.restore();
    expect(svg.querySelector('.ch-area')?.getAttribute('d')).toBe('M10 300L60 220L110 140L110 300L10 300Z');
  });

  it('moves only the vertex of the dragged point, not the baseline that shares its row', () => {
    expect(moveVertex('M10 300L60 220L110 140L110 300L10 300Z', 10, 300, 280)).toBe('M10 280L60 220L110 140L110 300L10 300Z');
  });
});

describe('pie', () => {
  const R = 100;
  const [CX, CY] = [200, 150];
  const slice = (i: number): string => node(`series.0.values.${i}`, [100, 50, 200, 200], `<path class="ch-slice" d="M${CX} ${CY}L${CX} ${CY - R}A${R} ${R} 0 0 1 ${CX + R} ${CY}Z"/>`);
  const pie = (): SVGSVGElement => {
    const svg = mount('pie', `<g class="ch-series oak-node" data-series="0" data-path="series.0" data-x="100" data-y="50" data-w="200" data-h="240"><g class="ch-pie">${slice(0)}${slice(1)}${slice(2)}</g></g>`);
    return svg;
  };

  it('reads centre and radius of the pie', () => {
    expect(pieGeometry(pie(), 0, 'pie')).toEqual({ cx: CX, cy: CY, ro: R, ri: 0 });
    expect(pieGeometry(pie(), 0, 'donut')?.ri).toBe(60);
  });

  it('draws a handle on each boundary between two slices of the selected pie', () => {
    openPartDoc(PIE, 'chart', ['series.0']);
    const svg = pie();
    chartGesture.decorate?.(svg, layer(svg, 'sel'), ['series.0']);
    const handles = [...svg.querySelectorAll('.g-split')];
    expect(handles.map((h) => h.getAttribute('data-grip'))).toEqual(['pie:1', 'pie:2']);
    expect(handles.map((h) => h.getAttribute('data-path'))).toEqual(['series.0.values.0', 'series.0.values.1']);
    const first = handles[0];
    expect(Number(first?.getAttribute('cx'))).toBeCloseTo(CX, 5);
    expect(Number(first?.getAttribute('cy'))).toBeCloseTo(CY + R, 5);
  });

  it('moves value between neighbours, never below zero, and writes both', () => {
    openPartDoc(PIE, 'chart', ['series.0']);
    const svg = pie();
    const p = press(svg, 'series.0.values.0', 'pie:1', { x: CX - R, y: CY });
    const drag = chartGesture.start(svg, p);
    drag?.move({ x: CX - R, y: CY - 40 }, false);
    expect(p.group.querySelector('path')?.getAttribute('d')).not.toBe(`M${CX} ${CY}L${CX} ${CY - R}A${R} ${R} 0 0 1 ${CX + R} ${CY}Z`);
    drag?.move({ x: CX + R, y: CY - 1 }, false);
    expect(drag?.finish()).toBe(true);
    const values = getAt(docNow(), 'series.0.values');
    expect(values).toEqual([80, 0, 20]);
  });

  it('snaps whole numbers and cancel restores the slice', () => {
    openPartDoc(PIE, 'chart', ['series.0']);
    const svg = pie();
    const p = press(svg, 'series.0.values.1', 'pie:2', { x: CX, y: CY + R });
    const before = p.group.querySelector('path')?.getAttribute('d');
    const drag = chartGesture.start(svg, p);
    drag?.move({ x: CX - 30, y: CY + 95 }, false);
    drag?.restore();
    expect(p.group.querySelector('path')?.getAttribute('d')).toBe(before);
    const again = chartGesture.start(svg, p);
    again?.move({ x: CX - 30, y: CY + 95 }, false);
    expect(again?.finish()).toBe(true);
    const [a, b, c] = (getAt(docNow(), 'series.0.values') as number[]) ?? [];
    expect(Number.isInteger(b)).toBe(true);
    expect(b !== undefined && c !== undefined && b + c).toBe(50);
    expect(a).toBe(50);
  });

  it('draws a full ring when one slice takes everything', () => {
    const d = slicePath({ cx: 0, cy: 0, ro: 10, ri: 0 }, -Math.PI / 2, (3 * Math.PI) / 2);
    expect(d.startsWith('M0 0L')).toBe(true);
  });

  it('has no grip on slices', () => {
    openPartDoc(PIE, 'chart');
    const svg = pie();
    expect(chartGesture.grip(press(svg, 'series.0.values.0').group, svg, { x: 0, y: 0 })).toBeUndefined();
    expect(chartGesture.start(svg, press(svg, 'series.0.values.0'))).toBeUndefined();
  });
});
