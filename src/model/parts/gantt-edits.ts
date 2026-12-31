import { modelTexts } from 'oak-format/engine/i18n/model.js';
import { isoDay, nextWorkday } from 'oak-format/engine/render/gantt-calendar.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { moveTo, objectAt, patchAt, produce } from 'oak-format/engine/model/path.js';
import { insertNear, objects, str } from 'oak-format/engine/model/parts/common.js';
import { afterOf, isSection, isTask, keepDate, newTask, setAfter, successors, TASK, tasksOf } from './gantt.js';
import { calendarOfDoc, isWritable, resolveDoc, shownDay } from './gantt-dates.js';
import type { PartEdit } from 'oak-format/engine/model/parts/types.js';

/* Gantt edits made from canvas gestures and inspector buttons. A string result is the reason of a refusal. */

const PROGRESS_STEP = 5;

/**
 * Makes the task at `to` depend on the task at `from`, or removes that link when it is there already (the target then
 * keeps its drawn date). Self links and links that would close a cycle are refused.
 */
export function toggleLink(doc: JsonObject, from: string, to: string): PartEdit | string {
  const source = objectAt(doc, from);
  const target = objectAt(doc, to);
  if (!source || !target || !isTask(doc, from) || !isTask(doc, to)) return modelTexts().gantt.dropOnTask;
  if (from === to) return modelTexts().gantt.selfDependency;
  const id = str(source.id);
  const preds = afterOf(target);
  if (preds.includes(id)) {
    const placed = resolveDoc(doc);
    const next = produce(doc, (d) => {
      const t = objectAt(d, to);
      if (!t) return;
      setAfter(t, preds.filter((p) => p !== id));
      keepDate(doc, t, placed);
    });
    return { doc: next, paths: [to] };
  }
  if (successors(doc, str(target.id)).has(id)) return modelTexts().gantt.cycle(id, str(target.id));
  const next = produce(doc, (d) => {
    const t = objectAt(d, to);
    if (t) setAfter(t, [...preds, id]);
  });
  return { doc: next, paths: [to] };
}

/** Why the task at `path` cannot go to section `section`: it is the last task of its own section. */
export function moveProblem(doc: JsonObject, path: string, section: number): string | undefined {
  const from = Number(TASK.exec(path)?.[1]);
  return from !== section && objects(objectAt(doc, `sections.${from}`)?.tasks).length <= 1 ? modelTexts().gantt.emptySection : undefined;
}

/**
 * Moves a task to position `index` (counted before the move) of section `section`; undefined when it stays where it is.
 * A section is never left without tasks (the schema needs one).
 */
export function moveTask(doc: JsonObject, path: string, section: number, index: number): PartEdit | string | undefined {
  if (!TASK.test(path) || !isSection(doc, `sections.${section}`)) return undefined;
  const problem = moveProblem(doc, path, section);
  if (problem) return problem;
  const r = moveTo(doc, path, `sections.${section}.tasks`, index);
  return r && { doc: r.doc, paths: [r.path] };
}

/** Percentage rounded to the progress step and kept within 0–100. */
export const progressStep = (pct: number): number => Math.min(100, Math.max(0, Math.round(pct / PROGRESS_STEP) * PROGRESS_STEP));

/** Sets the progress of a bar (0 removes the key); undefined when nothing changes or the path is not a bar. */
export function setProgress(doc: JsonObject, path: string, pct: number): PartEdit | undefined {
  const task = objectAt(doc, path);
  if (!task || !isTask(doc, path) || task.milestone === true) return undefined;
  const value = progressStep(pct);
  const stored = value === 0 ? undefined : value;
  if (task.progress === stored) return undefined;
  return { doc: patchAt(doc, path, { progress: stored }), paths: [path] };
}

/** Appends a new 5-day task to section `section`, starting on `day` (or the next working day); undefined when that date cannot be written. */
export function addTaskAt(doc: JsonObject, section: number, day: number): PartEdit | undefined {
  if (!isSection(doc, `sections.${section}`) || !isWritable(day)) return undefined;
  const start = nextWorkday(day, calendarOfDoc(doc));
  return isWritable(start) ? insertNear(doc, `sections.${section}.tasks`, undefined, newTask(doc, false, { start: isoDay(start) })) : undefined;
}

export function toggleCollapsed(doc: JsonObject, path: string): PartEdit | undefined {
  const section = objectAt(doc, path);
  if (!section || !isSection(doc, path)) return undefined;
  return { doc: patchAt(doc, path, { collapsed: section.collapsed === true ? undefined : true }), paths: [path] };
}

/** Saves every task's drawn dates (first and last day; a milestone's date twice) as the baseline; undefined when the plan does not resolve or ends in a date that cannot be written. */
export function saveBaseline(doc: JsonObject): JsonObject | undefined {
  const all = resolveDoc(doc);
  if (!all) return undefined;
  const baseline: JsonObject = {};
  for (const t of tasksOf(doc)) {
    const res = all.get(str(t.id));
    if (!res) continue;
    const [start, end] = [shownDay(res), Math.max(res.start, res.end) - 1];
    if (!isWritable(start) || !isWritable(end)) return undefined;
    baseline[str(t.id)] = { start: isoDay(start), end: isoDay(end) };
  }
  return produce(doc, (d) => {
    d.baseline = baseline;
  });
}

export function clearBaseline(doc: JsonObject): JsonObject | undefined {
  if (!('baseline' in doc)) return undefined;
  return produce(doc, (d) => {
    delete d.baseline;
  });
}
