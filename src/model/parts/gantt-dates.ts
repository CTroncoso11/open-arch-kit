import { addDays, calendarOf, countDays, isoDay, parseDay, isWorkday, nextWorkday, prevWorkday, resolveTasks, weekDays, type Calendar, type Resolved, type TaskDates } from 'oak-format/engine/render/gantt-calendar.js';
import type { Json, JsonObject, Patch } from 'oak-format/engine/model/model.js';
import { objectAt, patchAt } from 'oak-format/engine/model/path.js';
import { objects, str, strings } from 'oak-format/engine/model/parts/common.js';

/* Date math of the Gantt editor, mirroring the renderer through its shared calendar (render/gantt-calendar of oak-format). */

const opt = (v: Json | undefined): string | undefined => (typeof v === 'string' ? v : undefined);

export const workdaysOf = (doc: JsonObject): boolean => doc.workdays === true;

export const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** The plan's calendar; a holiday that is not a valid date yet (being typed) is ignored. */
export function calendarOfDoc(doc: JsonObject): Calendar {
  const holidays = Array.isArray(doc.holidays) ? strings(doc.holidays).filter((h) => ISO.test(h)) : [];
  try {
    return calendarOf(workdaysOf(doc), holidays);
  } catch {
    return calendarOf(workdaysOf(doc));
  }
}

export function taskDates(t: JsonObject): TaskDates {
  return {
    id: str(t.id),
    start: opt(t.start),
    after: typeof t.after === 'string' ? t.after : Array.isArray(t.after) ? strings(t.after) : undefined,
    lag: opt(t.lag),
    duration: opt(t.duration),
    end: opt(t.end),
    milestone: t.milestone === true,
  };
}

/** Where every task is drawn, or undefined when the plan does not resolve (bad date, cycle, unknown id…). */
export function resolveDoc(doc: JsonObject): Map<string, Resolved> | undefined {
  try {
    return resolveTasks(
      objects(doc.sections).map((s) => ({ tasks: objects(s.tasks).map(taskDates) })),
      calendarOfDoc(doc),
    );
  } catch {
    return undefined;
  }
}

/** The date shown for a task: first day of a bar, or the day of a milestone. */
export const shownDay = (res: Resolved): number => (res.task.milestone ? res.start - 1 : res.start);

/** Duration text for `n` days; whole weeks stay in weeks when the task already used them. */
export function durationText(n: number, cal: Calendar, weeks: boolean): string {
  const per = weekDays(cal);
  return weeks && n % per === 0 ? `${n / per}w` : `${n}d`;
}

/** Shifts a day by whole days; a non-working result (weekend in workdays mode, holiday) moves on in the drag direction. */
export function snapDay(day: number, days: number, cal: Calendar): number {
  const to = day + Math.round(days);
  if (isWorkday(to, cal)) return to;
  return days > 0 ? nextWorkday(to, cal) : prevWorkday(to, cal);
}

/** Result of a drag: how many calendar days the drawn element (or its right edge) really moves, and the new document. */
export interface DatePlan {
  shift: number;
  doc: JsonObject;
}

interface Located {
  task: JsonObject;
  res: Resolved;
  all: Map<string, Resolved>;
}

function locate(doc: JsonObject, path: string): Located | undefined {
  const task = objectAt(doc, path);
  const all = resolveDoc(doc);
  const res = task && all?.get(str(task.id));
  return task && all && res ? { task, res, all } : undefined;
}

/**
 * Moves a bar or milestone by `days`. It writes an explicit `start`; `after` stays while the new date is not earlier
 * than the end of the predecessors (the renderer takes the later of both), otherwise it is dropped so the task lands
 * where it was dropped. A task with `end` keeps its length (counted in workdays when the plan uses them).
 */
export function planMove(doc: JsonObject, path: string, days: number): DatePlan | undefined {
  const at = locate(doc, path);
  if (!at) return undefined;
  const { task, res, all } = at;
  const cal = calendarOfDoc(doc);
  const milestone = res.task.milestone === true;
  const from = shownDay(res);
  const to = snapDay(from, days, cal);
  if (to === from) return { shift: 0, doc };
  const floor = Math.max(Number.NEGATIVE_INFINITY, ...res.preds.map((p) => all.get(p)?.end ?? Number.NEGATIVE_INFINITY));
  const patch: Patch = { start: isoDay(to) };
  if ((milestone ? to + 1 : to) < floor) patch.after = undefined;
  if (!milestone && task.end !== undefined) patch.end = isoDay(addDays(to, countDays(res.start, res.end, cal), cal) - 1);
  return { shift: to - from, doc: patchAt(doc, path, patch) };
}

/** Moves the right edge of a bar by `days` (at least one day long); writes `duration` and removes `end`. */
export function planResize(doc: JsonObject, path: string, days: number): DatePlan | undefined {
  const at = locate(doc, path);
  if (!at || at.res.task.milestone) return undefined;
  const { task, res } = at;
  const cal = calendarOfDoc(doc);
  const n = Math.max(1, countDays(res.start, Math.max(res.start + 1, res.end + Math.round(days)), cal));
  const end = addDays(res.start, n, cal);
  if (end === res.end) return { shift: 0, doc };
  const duration = durationText(n, cal, str(task.duration).endsWith('w'));
  return { shift: end - res.end, doc: patchAt(doc, path, { duration, end: undefined }) };
}

const ANY_DAY = calendarOf(false);

/** Moves a date marker by whole days; markers may land on any day, weekends and holidays included. */
export function planMarkerMove(doc: JsonObject, path: string, days: number): DatePlan | undefined {
  const date = str(objectAt(doc, path)?.date);
  let from: number;
  try {
    from = parseDay(date);
  } catch {
    return undefined;
  }
  const to = snapDay(from, days, ANY_DAY);
  return to === from ? { shift: 0, doc } : { shift: to - from, doc: patchAt(doc, path, { date: isoDay(to) }) };
}
