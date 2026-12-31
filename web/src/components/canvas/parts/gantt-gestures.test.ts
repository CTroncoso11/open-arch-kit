// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { objects, str } from '../../../spec/parts/common';
import { getAt, objectAt } from 'oak-format/engine/model/path.js';
import { useDoc } from '../../../store/doc';
import { useSelection } from '../../../store/selection';
import { useUi } from '../../../store/ui';
import { setupDom } from '../../../test/setup-dom';
import { docNow, openPartDoc } from '../../inspector/parts/test-utils';
import { boxOf, groupOf } from '../dom';
import { paintSelection, partClick, partDoubleClick, planFor } from '../gestures';
import { layer } from '../overlay';
import { ganttGesture } from './gantt';
import { dayAt, ganttLayout, timelineLeft } from './gantt-rows';
import type { PartPress } from './types';

setupDom();

beforeEach(() => {
  if (typeof CSS === 'undefined') vi.stubGlobal('CSS', { escape: (s: string) => s });
});

const PLAN: JsonObject = {
  type: 'gantt',
  sections: [
    {
      title: 'Uno',
      tasks: [
        { id: 'a', name: 'A', start: '2026-12-07', duration: '1w' },
        { id: 'b', name: 'B', after: 'a', duration: '2d' },
      ],
    },
    { title: 'Dos', tasks: [{ id: 'c', name: 'C', start: '2026-12-21', duration: '2d' }] },
  ],
};

const DAY = 10;
const IDENTITY = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

/** Timeline from x=100 (2026-12-07), title rows 24 high and task rows 26 high, as the renderer lays them out. */
function drawing(): SVGSVGElement {
  const bar = (path: string, x: number, y: number, w: number, start: string): string =>
    `<g class="oak-node" data-path="${path}" data-x="${x}" data-y="${y}" data-w="${w}" data-h="14" data-start="${start}" data-day="${DAY}"><rect width="${w}"/></g>`;
  document.body.innerHTML =
    `<svg data-oak="gantt"><path class="g-grid-major" d="M100 0L100 126"/><path class="g-grid-major" d="M10 126L400 126"/>` +
    `<g class="oak-node" data-path="sections.0" data-x="10" data-y="0" data-w="390" data-h="24"><rect class="g-sec"/></g>` +
    bar('sections.0.tasks.0', 100, 30, 70, '2026-12-07') +
    bar('sections.0.tasks.1', 170, 56, 20, '2026-12-14') +
    `<g class="oak-node" data-path="sections.1" data-x="10" data-y="76" data-w="390" data-h="24"><rect class="g-sec"/></g>` +
    bar('sections.1.tasks.0', 240, 106, 20, '2026-12-21') +
    `<g class="g-load"><rect class="g-load-cell"/></g></svg>`;
  const svg = document.querySelector('svg');
  if (!svg) throw new Error('sin svg');
  Object.defineProperty(svg, 'getScreenCTM', { value: () => ({ ...IDENTITY, inverse: () => IDENTITY }) });
  return svg;
}

function press(svg: SVGSVGElement, path: string, grip: string, x?: number): PartPress {
  const group = groupOf(svg, 'oak-node', path);
  if (!group) throw new Error(path);
  const b = boxOf(group);
  return { path, group, grip, p0: { x: x ?? b.x + b.w / 2, y: b.y + b.h / 2 } };
}

const ids = (s: number): string[] => objects(objectAt(docNow(), `sections.${s}`)?.tasks).map((t) => str(t.id));
const selected = (): string[] => {
  const sel = useSelection.getState().selection;
  return sel.kind === 'node' ? sel.ids : [];
};

describe('gantt rows', () => {
  it('reads title rows, task rows, the timeline start and the day under a point', () => {
    const svg = drawing();
    const layout = ganttLayout(svg);
    expect(layout.map((s) => [s.path, s.rows.map((r) => [r.top, r.bottom])])).toEqual([
      ['sections.0', [[24, 50], [50, 76]]],
      ['sections.1', [[100, 126]]],
    ]);
    expect(timelineLeft(svg)).toBe(100);
    expect(dayAt(svg, 100)).toBe(dayAt(svg, 109));
    expect((dayAt(svg, 125) ?? 0) - (dayAt(svg, 100) ?? 0)).toBe(2);
  });
});

describe('gantt move to another row', () => {
  it('moves a bar below the next row and later in time, as one undo step', () => {
    openPartDoc(PLAN, 'gantt');
    const svg = drawing();
    const p = press(svg, 'sections.0.tasks.0', '', 120);
    const drag = ganttGesture.start(svg, p);
    drag?.move({ x: 120 + DAY, y: 70 }, false);
    expect(layer(svg, 'guides').querySelector('line')?.getAttribute('y1')).toBe('76');
    expect(drag?.finish()).toBe(true);
    expect(ids(0)).toEqual(['b', 'a']);
    expect(getAt(docNow(), 'sections.0.tasks.1.start')).toBe('2026-12-08');
    expect(selected()).toEqual(['sections.0.tasks.1']);
    useDoc.getState().undo();
    expect(ids(0)).toEqual(['a', 'b']);
    expect(getAt(docNow(), 'sections.0.tasks.0.start')).toBe('2026-12-07');
  });

  it('dropped on a section title it goes last in that section', () => {
    openPartDoc(PLAN, 'gantt');
    const svg = drawing();
    const drag = ganttGesture.start(svg, press(svg, 'sections.0.tasks.1', ''));
    drag?.move({ x: 180, y: 85 }, false);
    expect(layer(svg, 'drop').querySelector('rect')).not.toBeNull();
    expect(drag?.finish()).toBe(true);
    expect(ids(0)).toEqual(['a']);
    expect(ids(1)).toEqual(['c', 'b']);
  });

  it('refuses to empty a section and says why', () => {
    openPartDoc(PLAN, 'gantt');
    const svg = drawing();
    const drag = ganttGesture.start(svg, press(svg, 'sections.1.tasks.0', ''));
    drag?.move({ x: 250, y: 40 }, false);
    expect(layer(svg, 'guides').querySelector('line')).toBeNull();
    expect(drag?.finish()).toBe(false);
    expect(useUi.getState().toast).toBe('Una sección no puede quedar sin tareas.');
    expect(ids(1)).toEqual(['c']);
  });
});

describe('gantt handles', () => {
  it('a selected bar gets a link handle and a progress handle; a press on them starts that grip', () => {
    openPartDoc({ ...PLAN, sections: [{ title: 'Uno', tasks: [{ id: 'a', name: 'A', start: '2026-12-07', duration: '1w', progress: 40 }] }] }, 'gantt');
    const svg = drawing();
    paintSelection(svg, { kind: 'node', ids: ['sections.0.tasks.0'] });
    const link = layer(svg, 'sel').querySelector('.g-link');
    const prog = layer(svg, 'sel').querySelector('.g-prog');
    expect(link?.getAttribute('data-grip')).toBe('link');
    expect(prog?.getAttribute('cx')).toBe('128');
    const plan = planFor(svg, { target: link, clientX: 180, clientY: 37, shiftKey: false, altKey: false });
    expect(plan).toMatchObject({ mode: 'part', id: 'sections.0.tasks.0', grip: 'link' });
    paintSelection(svg, { kind: 'node', ids: ['sections.0.tasks.0', 'sections.0.tasks.1'] });
    expect(layer(svg, 'sel').querySelector('.g-link')).toBeNull();
  });

  it('go with a bar that its look takes elsewhere, which keeps its row', () => {
    openPartDoc(PLAN, 'gantt');
    const svg = drawing();
    const path = 'sections.0.tasks.0';
    const bar = groupOf(svg, 'oak-node', path);
    if (bar) bar.innerHTML = `<g class="oak-dress" transform="translate(40 60)">${bar.innerHTML}</g>`;
    paintSelection(svg, { kind: 'node', ids: [path] });
    const [link, prog] = ['.g-link', '.g-prog'].map((handle) => layer(svg, 'sel').querySelector(handle));
    expect([link?.getAttribute('cx'), link?.getAttribute('cy')]).toEqual(['210', '97']);
    expect([prog?.getAttribute('cx'), prog?.getAttribute('cy')]).toEqual(['140', '104']);
    const drag = ganttGesture.start(svg, { ...press(svg, path, ''), p0: { x: 160, y: 97 } });
    drag?.move({ x: 160, y: 97 }, false);
    expect(drag?.finish()).toBe(false);
  });

  it('drawing a link adds the dependency, drawing it again removes it, and a cycle is refused', () => {
    openPartDoc(PLAN, 'gantt');
    const svg = drawing();
    const link = (from: string, y: number): boolean | undefined => {
      const drag = ganttGesture.start(svg, press(svg, from, 'link'));
      drag?.move({ x: 150, y }, false);
      return drag?.finish();
    };
    expect(link('sections.1.tasks.0', 63)).toBe(true);
    expect(getAt(docNow(), 'sections.0.tasks.1.after')).toEqual(['a', 'c']);
    expect(link('sections.1.tasks.0', 63)).toBe(true);
    expect(getAt(docNow(), 'sections.0.tasks.1.after')).toBe('a');
    expect(link('sections.0.tasks.1', 37)).toBe(false);
    expect(useUi.getState().toast).toMatch(/ciclo/);
  });

  it('the progress handle sets the progress in steps of 5', () => {
    openPartDoc(PLAN, 'gantt');
    const svg = drawing();
    paintSelection(svg, { kind: 'node', ids: ['sections.0.tasks.0'] });
    const drag = ganttGesture.start(svg, press(svg, 'sections.0.tasks.0', 'progress', 100));
    drag?.move({ x: 100 + 0.43 * 70, y: 44 }, false);
    expect(layer(svg, 'drop').querySelector('text')?.textContent).toBe('45 %');
    expect(drag?.finish()).toBe(true);
    expect(getAt(docNow(), 'sections.0.tasks.0.progress')).toBe(45);
  });
});

describe('gantt double-click', () => {
  const dbl = (svg: SVGSVGElement, target: Element | null, x: number, y: number): boolean => partDoubleClick(svg, { target, clientX: x, clientY: y });

  it('on an empty spot of a section timeline adds a task that day and selects it', () => {
    openPartDoc(PLAN, 'gantt');
    const svg = drawing();
    expect(dbl(svg, svg, 300, 113)).toBe(true);
    expect(objectAt(docNow(), 'sections.1.tasks.1')).toEqual({ id: 'tarea', name: 'Nueva tarea', start: '2026-12-27', duration: '5d' });
    expect(selected()).toEqual(['sections.1.tasks.1']);
  });

  it('ignores the task table, bars, the workload lane and the space below the plan', () => {
    openPartDoc(PLAN, 'gantt');
    const svg = drawing();
    expect(dbl(svg, svg, 50, 113)).toBe(false);
    expect(dbl(svg, groupOf(svg, 'oak-node', 'sections.0.tasks.0')?.querySelector('rect') ?? null, 120, 37)).toBe(false);
    expect(dbl(svg, svg.querySelector('.g-load rect'), 300, 113)).toBe(false);
    expect(dbl(svg, svg, 300, 140)).toBe(false);
    expect(ids(1)).toEqual(['c']);
  });

  it('leaves a section title for the text editor, and its triangle folds and unfolds it with one click', () => {
    openPartDoc(PLAN, 'gantt');
    const svg = drawing();
    const section = groupOf(svg, 'oak-node', 'sections.1');
    expect(dbl(svg, section?.querySelector('rect') ?? null, 200, 88)).toBe(false);
    section?.insertAdjacentHTML('beforeend', '<path class="g-fold" d="M2 88h5l-2.5 4Z"/>');
    const triangle = section?.querySelector('.g-fold') ?? null;
    const click = (target: Element | null): boolean => partClick(svg, { target, clientX: 0, clientY: 0 });
    expect(click(section?.querySelector('rect') ?? null)).toBe(false);
    expect(click(triangle)).toBe(true);
    expect(getAt(docNow(), 'sections.1.collapsed')).toBe(true);
    // The second click of a double one unfolds it, and nothing more happens.
    expect(dbl(svg, triangle, 4, 88)).toBe(true);
    expect(click(triangle)).toBe(true);
    expect(objectAt(docNow(), 'sections.1')).not.toHaveProperty('collapsed');
  });
});
