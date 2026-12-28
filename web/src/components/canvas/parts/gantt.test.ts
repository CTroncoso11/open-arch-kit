// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt, objectAt } from 'oak-format/engine/model/path.js';
import { setupDom } from '../../../test/setup-dom';
import { docNow, openPartDoc } from '../../inspector/parts/test-utils';
import { boxOf, groupOf } from '../dom';
import { ganttGesture } from './gantt';

setupDom();

beforeEach(() => {
  if (typeof CSS === 'undefined') vi.stubGlobal('CSS', { escape: (s: string) => s });
});

const PLAN: JsonObject = {
  type: 'gantt',
  workdays: true,
  sections: [
    {
      title: 'S',
      tasks: [
        { id: 'a', name: 'A', start: '2026-12-07', duration: '1w' },
        { id: 'b', name: 'B', after: 'a', duration: '2d' },
        { id: 'm', name: 'M', after: 'b', milestone: true },
      ],
    },
  ],
};

const DAY = 10;

function drawing(): SVGSVGElement {
  document.body.innerHTML =
    `<svg data-oak="gantt"><g class="oak-node" data-path="sections.0" data-x="0" data-y="0" data-w="300" data-h="24"><rect/></g>` +
    `<g class="oak-node" data-path="sections.0.tasks.0" data-x="100" data-y="30" data-w="50" data-h="14" data-day="${DAY}"><rect width="50"/></g>` +
    `<g class="oak-node" data-path="sections.0.tasks.1" data-x="170" data-y="56" data-w="20" data-h="14" data-day="${DAY}"><rect width="20"/></g>` +
    `<g class="oak-node" data-path="sections.0.tasks.2" data-x="184" data-y="80" data-w="12" data-h="12" data-day="${DAY}" data-ms="1"><path/></g>` +
    `<g class="oak-node" data-path="markers.0" data-x="128" data-y="20" data-w="6" data-h="90"><line/></g>` +
    `<g class="oak-node" data-path="sections.0" data-x="100" data-y="4" data-w="80" data-h="8"><rect/></g></svg>`;
  const svg = document.querySelector('svg');
  if (!svg) throw new Error('sin svg');
  Object.defineProperty(svg, 'getScreenCTM', { value: () => null });
  return svg;
}

function press(svg: SVGSVGElement, path: string, grip: string, x: number) {
  const group = groupOf(svg, 'oak-node', path);
  if (!group) throw new Error(path);
  const b = boxOf(group);
  return { path, group, grip, p0: { x, y: b.y + b.h / 2 } };
}

describe('gantt gesture', () => {
  it('grabs the right edge of bars, the body of tasks and milestones, never sections', () => {
    const svg = drawing();
    const bar = press(svg, 'sections.0.tasks.0', '', 0).group;
    expect(ganttGesture.grip(bar, bar, { x: 120, y: 35 })).toBe('');
    expect(ganttGesture.grip(bar, bar, { x: 147, y: 35 })).toBe('end');
    const ms = press(svg, 'sections.0.tasks.2', '', 0).group;
    expect(ganttGesture.grip(ms, ms, { x: 195, y: 85 })).toBe('');
    const sec = press(svg, 'sections.0', '', 0).group;
    expect(ganttGesture.grip(sec, sec, { x: 10, y: 10 })).toBeUndefined();
  });

  it('moves a bar by whole days, follows the pointer and skips the weekend', () => {
    openPartDoc(PLAN, 'gantt');
    const svg = drawing();
    const p = press(svg, 'sections.0.tasks.0', '', 120);
    const drag = ganttGesture.start(svg, p);
    drag?.move({ x: 120 + 5 * DAY + 3, y: p.p0.y }, false);
    expect(p.group.getAttribute('transform')).toBe('translate(70 0)');
    expect(drag?.finish()).toBe(true);
    expect(getAt(docNow(), 'sections.0.tasks.0.start')).toBe('2026-12-14');
  });

  it('dragging before the predecessors drops `after`', () => {
    openPartDoc(PLAN, 'gantt');
    const svg = drawing();
    const p = press(svg, 'sections.0.tasks.1', '', 175);
    const drag = ganttGesture.start(svg, p);
    drag?.move({ x: 175 - 3 * DAY, y: p.p0.y }, false);
    expect(drag?.finish()).toBe(true);
    expect(objectAt(docNow(), 'sections.0.tasks.1')).toMatchObject({ start: '2026-12-11', duration: '2d' });
    expect(getAt(docNow(), 'sections.0.tasks.1.after')).toBeUndefined();
  });

  it('stretches a bar from its right edge and writes the duration', () => {
    openPartDoc(PLAN, 'gantt');
    const svg = drawing();
    const p = press(svg, 'sections.0.tasks.1', 'end', 190);
    const drag = ganttGesture.start(svg, p);
    drag?.move({ x: 190 + 1 * DAY, y: 0 }, false);
    expect(p.group.querySelector('rect')?.getAttribute('width')).toBe('30');
    expect(drag?.finish()).toBe(true);
    expect(getAt(docNow(), 'sections.0.tasks.1.duration')).toBe('3d');
  });

  it('a tiny drag changes nothing and restores the bar', () => {
    openPartDoc(PLAN, 'gantt');
    const svg = drawing();
    const p = press(svg, 'sections.0.tasks.1', 'end', 190);
    const drag = ganttGesture.start(svg, p);
    drag?.move({ x: 193, y: 0 }, false);
    expect(drag?.finish()).toBe(false);
    drag?.restore();
    expect(p.group.querySelector('rect')?.getAttribute('width')).toBe('20');
    expect(getAt(docNow(), 'sections.0.tasks.1.duration')).toBe('2d');
  });

  it('drags a date marker by whole days, taking the day width from the timeline', () => {
    openPartDoc({ ...PLAN, markers: [{ date: '2026-12-10', label: 'Entrega' }] }, 'gantt');
    const svg = drawing();
    const marker = press(svg, 'markers.0', '', 130);
    expect(ganttGesture.grip(marker.group, marker.group, { x: 130, y: 50 })).toBe('');
    const drag = ganttGesture.start(svg, marker);
    drag?.move({ x: 130 + 2 * DAY + 4, y: 0 }, false);
    expect(marker.group.getAttribute('transform')).toBe('translate(20 0)');
    expect(drag?.finish()).toBe(true);
    expect(getAt(docNow(), 'markers.0.date')).toBe('2026-12-12');
  });

  it('a summary bar selects its section but does not drag', () => {
    const svg = drawing();
    const bars = svg.querySelectorAll<SVGGElement>('g[data-path="sections.0"]');
    const summary = bars[1];
    if (!summary) throw new Error('sin barra resumen');
    expect(ganttGesture.grip(summary, summary, { x: 120, y: 8 })).toBeUndefined();
  });
});
