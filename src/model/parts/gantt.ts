import { modelTexts } from 'oak-format/engine/i18n/model.js';
import { isoDay, type Resolved } from 'oak-format/engine/render/gantt-calendar.js';
import { takeId } from 'oak-format/engine/model/ids.js';
import { isObject, type JsonObject, type ShapeColor } from 'oak-format/engine/model/model.js';
import { joinPath, listAt, objectAt, produce, removeAll } from 'oak-format/engine/model/path.js';
import { duplicateAfter, idProblem, insertNear, objects, outermost, removeGuarded, str, strings, takenBeside } from 'oak-format/engine/model/parts/common.js';
import { ISO, resolveDoc, shownDay } from './gantt-dates.js';
import type { PartDescriptor, PartEdit } from 'oak-format/engine/model/parts/types.js';

export const TASK = /^sections\.(\d+)\.tasks\.(\d+)$/;
const SECTION = /^sections\.(\d+)$/;
const MARKER = /^markers\.\d+$/;
const NEW_DURATION = '5d';
export const MARKER_COLOR: ShapeColor = 'red';

const sectionsOf = (doc: JsonObject): JsonObject[] => objects(doc.sections);
export const tasksOf = (doc: JsonObject): JsonObject[] => sectionsOf(doc).flatMap((s) => objects(s.tasks));
const taskIds = (doc: JsonObject): string[] => tasksOf(doc).map((t) => str(t.id));
export const afterOf = (t: JsonObject): string[] => (typeof t.after === 'string' ? [t.after] : strings(t.after));

export const isTask = (doc: JsonObject, path: string): boolean => TASK.test(path) && objectAt(doc, path) !== undefined;
export const isSection = (doc: JsonObject, path: string): boolean => SECTION.test(path) && objectAt(doc, path) !== undefined;
const isMarker = (doc: JsonObject, path: string): boolean => MARKER.test(path) && objectAt(doc, path) !== undefined;
const sectionOf = (path: string): string | undefined => {
  const m = TASK.exec(path) ?? SECTION.exec(path);
  return m ? `sections.${m[1]}` : undefined;
};

/** Writes `after` back as a string, an array or nothing (then `lag`, which needs a predecessor, goes too). */
export function setAfter(t: JsonObject, ids: readonly string[]): void {
  if (ids.length > 0) {
    t.after = ids.length === 1 ? (ids[0] ?? '') : [...ids];
    return;
  }
  delete t.after;
  delete t.lag;
}

/** Date for a task that has nothing before it: the plan's «today», else its first date, else the real today. */
export function firstDate(doc: JsonObject): string {
  const all = resolveDoc(doc);
  const days = all ? [...all.values()].map(shownDay) : [];
  return str(doc.today) || (days.length > 0 ? isoDay(Math.min(...days)) : new Date().toISOString().slice(0, 10));
}

/** A task left without predecessors keeps its drawn date (from `placed`, the plan before the edit) as `start`. */
export function keepDate(doc: JsonObject, t: JsonObject, placed: Map<string, Resolved> | undefined): void {
  if (afterOf(t).length > 0 || t.start !== undefined) return;
  const res = placed?.get(str(t.id));
  t.start = res ? isoDay(shownDay(res)) : firstDate(doc);
}

const whenAfter = (doc: JsonObject, prev: string | undefined): JsonObject => (prev === undefined ? { start: firstDate(doc) } : { after: prev });

export function newTask(doc: JsonObject, milestone: boolean, when: JsonObject): JsonObject {
  const id = takeId(milestone ? 'hito' : 'tarea', takenBeside(doc, taskIds(doc)));
  const t = modelTexts().gantt;
  return milestone ? { id, name: t.newMilestone, ...when, milestone: true } : { id, name: t.newTask, ...when, duration: NEW_DURATION };
}

function addTask(doc: JsonObject, milestone: boolean, selected: readonly string[]): PartEdit | undefined {
  const sel = selected.find((p) => isTask(doc, p) || isSection(doc, p));
  const count = sectionsOf(doc).length;
  const section = (sel && sectionOf(sel)) ?? (count > 0 ? `sections.${count - 1}` : undefined);
  if (!section) return undefined;
  const list = joinPath(section, 'tasks');
  const after = sel && isTask(doc, sel) ? sel : undefined;
  const prev = objectAt(doc, after ?? `${list}.${(listAt(doc, list)?.length ?? 0) - 1}`);
  return insertNear(doc, list, after, newTask(doc, milestone, whenAfter(doc, prev && str(prev.id))));
}

function addSection(doc: JsonObject, selected: readonly string[]): PartEdit | undefined {
  const sel = selected.map(sectionOf).find((p) => p !== undefined && isSection(doc, p));
  const last = tasksOf(doc).at(-1);
  const section = { title: modelTexts().gantt.newSection, tasks: [newTask(doc, false, whenAfter(doc, last && str(last.id)))] };
  return insertNear(doc, 'sections', sel, section);
}

/** Task ids that depend (directly or not) on `id`; offering them as predecessors would make a cycle. */
export function successors(doc: JsonObject, id: string): Set<string> {
  const out = new Set<string>([id]);
  const tasks = tasksOf(doc);
  for (let grew = true; grew; ) {
    grew = false;
    for (const t of tasks) {
      const tid = str(t.id);
      if (!out.has(tid) && afterOf(t).some((p) => out.has(p))) {
        out.add(tid);
        grew = true;
      }
    }
  }
  return out;
}

/** Sections whose every task is removed go away whole. */
function expand(doc: JsonObject, paths: readonly string[]): string[] {
  const list = outermost(paths.filter((p) => isTask(doc, p) || isSection(doc, p)));
  const out = list.filter((p) => !TASK.test(p));
  sectionsOf(doc).forEach((s, i) => {
    const sec = `sections.${i}`;
    const mine = list.filter((p) => sectionOf(p) === sec && TASK.test(p));
    if (mine.length === 0) return;
    if (mine.length >= objects(s.tasks).length) out.push(sec);
    else out.push(...mine);
  });
  return [...new Set(out)];
}

/** Keeps only the baseline entries whose task is still there; an empty baseline goes away. */
function pruneBaseline(d: JsonObject, kept: ReadonlySet<string>): void {
  const base = d.baseline;
  if (!isObject(base)) return;
  for (const id of Object.keys(base)) if (!kept.has(id)) delete base[id];
  if (Object.keys(base).length === 0) delete d.baseline;
}

/** Drops removed ids from `after` and the baseline; a task left with no anchor keeps its drawn date as `start`. */
function removeTasks(doc: JsonObject, paths: readonly string[]): JsonObject {
  const next = removeGuarded(doc, expand(doc, paths), ['sections']);
  if (next === doc) return doc;
  const kept = new Set(taskIds(next));
  const placed = resolveDoc(doc);
  return produce(next, (d) => {
    for (const t of tasksOf(d)) {
      const before = afterOf(t);
      const after = before.filter((id) => kept.has(id));
      if (after.length === before.length) continue;
      setAfter(t, after);
      keepDate(doc, t, placed);
    }
    pruneBaseline(d, kept);
  });
}

/** Deletes `key` when it holds an empty array, so the file stays minimal. */
function dropEmpty(doc: JsonObject, key: string): JsonObject {
  const list = doc[key];
  if (!Array.isArray(list) || list.length > 0) return doc;
  return produce(doc, (d) => {
    delete d[key];
  });
}

function remove(doc: JsonObject, paths: readonly string[]): JsonObject {
  const marks = paths.filter((p) => isMarker(doc, p));
  const base = marks.length === 0 ? doc : dropEmpty(removeAll(doc, marks), 'markers');
  return removeTasks(base, paths.filter((p) => !MARKER.test(p)));
}

/** Adds a holiday keeping the list sorted and without repeats; anything but a YYYY-MM-DD date is ignored. */
export function addHoliday(doc: JsonObject, day: string): JsonObject {
  const list = strings(doc.holidays);
  if (!ISO.test(day) || list.includes(day)) return doc;
  return produce(doc, (d) => {
    d.holidays = [...list, day].sort();
  });
}

export function removeHoliday(doc: JsonObject, day: string): JsonObject {
  const list = strings(doc.holidays);
  if (!list.includes(day)) return doc;
  const rest = list.filter((h) => h !== day);
  return produce(doc, (d) => {
    if (rest.length === 0) delete d.holidays;
    else d.holidays = rest;
  });
}

/** Appends a date marker on the plan's first date (or «today»). */
export function addMarker(doc: JsonObject): PartEdit | undefined {
  return insertNear(doc, 'markers', undefined, { date: firstDate(doc), label: modelTexts().gantt.newMarker });
}

export interface MarkerPatch {
  date?: string;
  label?: string;
  /** Present with undefined (or the default red) removes the key. */
  color?: ShapeColor | undefined;
}

/** Edits a marker; a date that is not complete yet is ignored and the label may be empty (the schema needs the key). */
export function patchMarker(doc: JsonObject, path: string, patch: MarkerPatch): JsonObject {
  if (!isMarker(doc, path)) return doc;
  return produce(doc, (d) => {
    const m = objectAt(d, path);
    if (!m) return;
    if (patch.date !== undefined && ISO.test(patch.date)) m.date = patch.date;
    if (patch.label !== undefined) m.label = patch.label;
    if ('color' in patch) {
      if (patch.color === undefined || patch.color === MARKER_COLOR) delete m.color;
      else m.color = patch.color;
    }
  });
}

function duplicate(doc: JsonObject, paths: readonly string[]): PartEdit | undefined {
  const list = outermost(paths).filter((p) => isTask(doc, p) || isSection(doc, p));
  return duplicateAfter(doc, list, (copy, draft) => {
    const taken = takenBeside(draft, taskIds(draft));
    const tasks = Array.isArray(copy.tasks) ? objects(copy.tasks) : [copy];
    const renamed = new Map(tasks.map((t) => [str(t.id), takeId(str(t.id), taken)]));
    for (const t of tasks) {
      t.id = renamed.get(str(t.id)) ?? str(t.id);
      if (tasks.length > 1 || copy !== t) setAfter(t, afterOf(t).map((p) => renamed.get(p) ?? p));
    }
  });
}

function rename(doc: JsonObject, path: string, key: string, next: string): JsonObject | string {
  const task = objectAt(doc, path);
  if (key !== 'id' || !task || !isTask(doc, path)) return doc;
  const current = str(task.id);
  const problem = idProblem(next, current, taskIds(doc));
  if (problem) return problem;
  if (next === current) return doc;
  return produce(doc, (d) => {
    const own = objectAt(d, path);
    if (own) own.id = next;
    for (const t of tasksOf(d)) if (afterOf(t).includes(current)) setAfter(t, afterOf(t).map((p) => (p === current ? next : p)));
    const base = d.baseline;
    const saved = isObject(base) ? base[current] : undefined;
    if (isObject(base) && saved !== undefined) {
      base[next] = saved;
      delete base[current];
    }
  });
}

export const gantt: PartDescriptor = {
  kind: 'gantt',
  role: (doc, path) => {
    if (path === '') return 'root';
    if (isSection(doc, path)) return 'section';
    if (isMarker(doc, path)) return 'marker';
    if (!isTask(doc, path)) return undefined;
    return objectAt(doc, path)?.milestone === true ? 'milestone' : 'task';
  },
  name: (doc, path) => {
    const o = objectAt(doc, path);
    if (path === '') return str(doc.title);
    if (isMarker(doc, path)) return str(o?.label) || str(o?.date) || modelTexts().parts.unnamed;
    return (isSection(doc, path) ? str(o?.title) : str(o?.name) || str(o?.id)) || modelTexts().parts.unnamed;
  },
  get palette() {
    const { names: n, content: s, gantt: t } = modelTexts();
    return [
      { key: 'task', label: n.task, thumb: 'gantt-task' as const },
      { key: 'milestone', label: t.milestone, thumb: 'gantt-milestone' as const },
      { key: 'section', label: s.section, thumb: 'gantt-section' as const },
    ];
  },
  add: (doc, key, selected) => {
    if (key === 'section') return addSection(doc, selected);
    return key === 'task' || key === 'milestone' ? addTask(doc, key === 'milestone', selected) : undefined;
  },
  remove,
  duplicate,
  rename,
  refs: (doc, path, key) => {
    const task = objectAt(doc, path);
    if (key !== 'after' || !isObject(task)) return [];
    const blocked = successors(doc, str(task.id));
    return taskIds(doc).filter((id) => !blocked.has(id));
  },
};
