import { parseDay } from 'oak-format/engine/render/gantt-calendar.js';
import type { Box } from 'oak-format/engine/model/model.js';
import { TASK } from '../../../spec/parts/gantt';
import { boxOf, groups, idOf } from '../dom';
import { CLS } from '../svg-names';

/* Row geometry of a rendered Gantt, read from the groups' data attributes (the renderer's layout is not shared). */

const SECTION = /^sections\.(\d+)$/;
const GRID_LINE = /^M([\d.-]+) ([\d.-]+)L([\d.-]+) ([\d.-]+)$/;

interface TaskRow {
  path: string;
  index: number;
  box: Box;
  top: number;
  bottom: number;
}

export interface SectionBand {
  path: string;
  index: number;
  head: Box;
  /** Drawn task rows; empty when the section is collapsed. */
  rows: TaskRow[];
}

/** Where a dragged task would go: `index` in section `section` (counted before the move); `line` is the y of the insertion line, undefined when dropped on the section's title. */
export interface RowSlot {
  section: number;
  index: number;
  line: number | undefined;
}

interface Bar {
  path: string;
  section: number;
  index: number;
  box: Box;
}

function bars(svg: SVGSVGElement): Bar[] {
  return groups(svg, CLS.node).flatMap((g) => {
    const m = TASK.exec(idOf(g));
    return m ? [{ path: idOf(g), section: Number(m[1]), index: Number(m[2]), box: boxOf(g) }] : [];
  });
}

/** Section title rows (the first group of each path: summary bars share it) with their task rows, in document order. */
export function ganttLayout(svg: SVGSVGElement): SectionBand[] {
  const heads = new Map<number, Box>();
  for (const g of groups(svg, CLS.node)) {
    const m = SECTION.exec(idOf(g));
    if (m && !g.classList.contains('g-summary') && !heads.has(Number(m[1]))) heads.set(Number(m[1]), boxOf(g));
  }
  const all = bars(svg);
  const first = all.find((b) => b.index === 0 && heads.has(b.section));
  const firstHead = first && heads.get(first.section);
  const rowH = first && firstHead ? 2 * (first.box.y + first.box.h / 2 - (firstHead.y + firstHead.h)) : 0;
  return [...heads.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([index, head]) => {
      const top = head.y + head.h;
      const rows = all
        .filter((b) => b.section === index)
        .sort((a, b) => a.index - b.index)
        .map((b) => ({ path: b.path, index: b.index, box: b.box, top: top + b.index * rowH, bottom: top + (b.index + 1) * rowH }));
      return { path: `sections.${index}`, index, head, rows };
    });
}

export const rowAt = (layout: readonly SectionBand[], y: number): TaskRow | undefined =>
  layout.flatMap((s) => s.rows).find((r) => y >= r.top && y < r.bottom);

/** Section whose task rows (not its title) contain `y`. */
export const bandAt = (layout: readonly SectionBand[], y: number): SectionBand | undefined =>
  layout.find((s) => s.rows.length > 0 && y >= s.head.y + s.head.h && y < (s.rows.at(-1)?.bottom ?? 0));

/** Slot under `y`: a task row's upper or lower half, or a section title (append; `count` gives its task count). */
export function slotAt(layout: readonly SectionBand[], y: number, count: (section: number) => number): RowSlot | undefined {
  for (const s of layout) {
    if (y >= s.head.y && y < s.head.y + s.head.h) return { section: s.index, index: count(s.index), line: undefined };
    const row = s.rows.find((r) => y >= r.top && y < r.bottom);
    if (!row) continue;
    const before = y < (row.top + row.bottom) / 2;
    return { section: s.index, index: before ? row.index : row.index + 1, line: before ? row.top : row.bottom };
  }
  return undefined;
}

/** Left end of the timeline: the leftmost vertical major grid line, else the leftmost bar. */
export function timelineLeft(svg: SVGSVGElement): number {
  const xs = [...svg.querySelectorAll('path.g-grid-major')].flatMap((el) => {
    const m = GRID_LINE.exec(el.getAttribute('d') ?? '');
    return m && m[1] === m[3] ? [Number(m[1])] : [];
  });
  return Math.min(...(xs.length > 0 ? xs : bars(svg).map((b) => b.box.x)));
}

/** Day (UTC day number) drawn at `x`, measured from a dated task: a bar starts at the left edge of its first day, a milestone sits at the end of its day. */
export function dayAt(svg: SVGSVGElement, x: number): number | undefined {
  const dated = groups(svg, CLS.node).filter((g) => TASK.test(idOf(g)) && Number(g.getAttribute('data-day')) > 0);
  const ref = dated.find((g) => !g.hasAttribute('data-ms')) ?? dated[0];
  if (!ref) return undefined;
  const ppd = Number(ref.getAttribute('data-day'));
  const b = boxOf(ref);
  let start: number;
  try {
    start = parseDay(ref.getAttribute('data-start') ?? '');
  } catch {
    return undefined;
  }
  const [edge, first] = ref.hasAttribute('data-ms') ? [b.x + b.w / 2, start + 1] : [b.x, start];
  return first + Math.floor((x - edge) / ppd + 1e-6);
}
