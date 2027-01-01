import { z } from 'zod';
import { parseDay } from 'oak-format/engine/render/gantt-calendar.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { objectAt, patchAt } from 'oak-format/engine/model/path.js';
import { str } from 'oak-format/engine/model/parts/common.js';
import {
  addHoliday,
  addMarker,
  afterOf,
  gantt,
  isSection,
  isTask,
  patchMarker,
  removeHoliday,
  TASK,
  type MarkerPatch,
} from '../model/parts/gantt.js';
import { addTaskAt, clearBaseline, moveTask, progressStep, saveBaseline, setProgress, toggleCollapsed, toggleLink } from '../model/parts/gantt-edits.js';
import { ISO, isWritable, planMarkerMove, planMove, planResize, resolveDoc, shownDay } from '../model/parts/gantt-dates.js';
import { ShapeColorSchema } from 'oak-format/engine/specs/style.js';
import { isRefusal, resolveRef, type Refusal } from './refs.js';
import { defineCommand, edited, refuse, type Command, type CommandResult } from './types.js';
import { commandsTexts } from '../i18n/commands.js';
import { nodeSelection } from './parts.js';

const GANTT_ACTIONS = ['link', 'move', 'progress', 'add_task', 'collapse', 'dates', 'baseline', 'marker', 'holiday'] as const;
const TASK_REF_HELP = 'Task id as it appears in the JSON, or its JSON path "sections.N.tasks.M".';
const SECTION_REF_HELP = 'Target section: 0-based index or JSON path "sections.N".';
const MARKER_REF_HELP = 'Date marker: JSON path "markers.N" or 0-based index.';

const TaskRef = z.string().min(1).describe(TASK_REF_HELP);
const SectionRef = z.union([z.number().int().min(0), z.string().min(1)]).describe(SECTION_REF_HELP);
const MarkerRef = z.union([z.string().min(1), z.number().int().min(0)]).describe(MARKER_REF_HELP);
const Shift = z.number({ error: () => commandsTexts().gantt.shiftNumber }).describe('Days to shift (can be negative).');
const IsoDate = z.string().min(1).describe('ISO date YYYY-MM-DD.');
const MarkerColor = ShapeColorSchema.nullable().optional().describe('Marker color; null removes the color (it stays red).');
const MarkerOp = z.enum(['add', 'update', 'move', 'remove'], { error: () => commandsTexts().gantt.badMarkerOp });
const HolidayOp = z.enum(['add', 'remove'], { error: () => commandsTexts().gantt.badHolidayOp });
const BaselineOp = z.enum(['save', 'clear'], { error: () => commandsTexts().gantt.badBaselineOp });

const GanttArgsSchema = z.discriminatedUnion(
  'action',
  [
    z.object({
      action: z.literal('link'),
      from: TaskRef,
      to: TaskRef,
    }),
    z.object({
      action: z.literal('move'),
      task: TaskRef,
      section: z.number().int().min(0).describe('Target section: 0-based index.'),
      index: z.number().int().min(0).describe('Position inside the section, counted before the move.'),
      shift: Shift.optional().describe('Days the task is also shifted in time (optional).'),
    }),
    z.object({
      action: z.literal('progress'),
      task: TaskRef,
      pct: z
        .number({ error: () => commandsTexts().gantt.pctNumber })
        .min(0, { error: () => commandsTexts().gantt.pctRange })
        .max(100, { error: () => commandsTexts().gantt.pctRange }),
    }),
    z.object({
      action: z.literal('add_task'),
      section: SectionRef,
      day: z.number().int().describe('UTC day (day number) where the task starts; alternative to start.').optional(),
      start: z.string().min(1).describe('Start date YYYY-MM-DD; alternative to day.').optional(),
      label: z.string().min(1).describe('Visible name of the task (field name).').optional(),
    }),
    z.object({
      action: z.literal('collapse'),
      section: SectionRef.optional(),
      task: TaskRef.optional().describe('Task whose section is collapsed or expanded; alternative to section.'),
      collapsed: z.boolean().optional().describe('true collapses, false expands; omitted toggles.'),
    }),
    z.object({
      action: z.literal('dates'),
      task: TaskRef,
      start: z.string().min(1).describe('New start date YYYY-MM-DD.').optional(),
      end: z.string().min(1).describe('New end date YYYY-MM-DD.').optional(),
      shift: Shift.optional().describe('Shift the task N days like dragging it; do not combine with start/end.'),
    }),
    z.object({
      action: z.literal('baseline'),
      op: BaselineOp,
    }),
    z.object({
      action: z.literal('marker'),
      op: MarkerOp,
      marker: MarkerRef.optional(),
      date: IsoDate.optional(),
      label: z.string().describe('Visible label of the date marker.').optional(),
      color: MarkerColor,
      shift: Shift.optional(),
    }),
    z.object({
      action: z.literal('holiday'),
      op: HolidayOp,
      day: z.string().min(1).describe('Holiday date YYYY-MM-DD.'),
    }),
  ],
  { error: () => commandsTexts().gantt.badAction(GANTT_ACTIONS.join(', ')) },
);

type GanttArgs = z.output<typeof GanttArgsSchema>;
type ArgsOf<A extends GanttArgs['action']> = Extract<GanttArgs, { action: A }>;

const GanttMcpShape = {
  action: z.enum(GANTT_ACTIONS).describe('Action to do on the Gantt chart.'),
  from: TaskRef.optional(),
  to: TaskRef.optional(),
  task: TaskRef.optional(),
  section: SectionRef.optional(),
  index: z.number().int().min(0).optional(),
  shift: Shift.optional(),
  pct: z.number().optional(),
  day: z.union([z.number().int(), z.string().min(1)]).optional(),
  start: z.string().min(1).optional(),
  end: z.string().min(1).optional(),
  label: z.string().optional(),
  collapsed: z.boolean().optional(),
  op: z.enum(['save', 'clear', 'add', 'update', 'move', 'remove']).optional(),
  marker: MarkerRef.optional(),
  date: z.string().min(1).optional(),
  color: MarkerColor,
};

const DESCRIPTION =
  'Edit a Gantt chart (type gantt) like the editor does; each call is one undoable step. Identify tasks by their JSON id or by their path "sections.N.tasks.M"; sections by 0-based index or path "sections.N"; date markers by path "markers.N" or 0-based index. Actions (field action): ' +
  'link {from, to}: toggles the dependency where "to" depends on "from" (adds it or, if it exists, removes it and keeps the drawn date of "to"); refuses links to itself or links that form a cycle. ' +
  'move {task, section, index, shift?}: moves the task to another row, placing it in the target section at position index counted before the task is taken out; never leaves a section without tasks. Optional shift (days) also shifts it in time in the same step, like dragging the bar on the canvas. ' +
  'progress {task, pct}: sets progress 0-100 rounded to multiples of 5; 0 removes progress; milestones have no progress. ' +
  'add_task {section, day or start, label?}: adds a new 5-day task with a new id at the end of the section; day is the UTC day number and start an ISO date YYYY-MM-DD; on a non-working day it starts the next working day; label fills the name (field name). ' +
  'collapse {section or task, collapsed?}: collapses or expands the given section (or the section of task); collapsed true collapses, false expands and omitted toggles, like a double click on the title. ' +
  'dates {task, start?, end?, shift?}: uses the date plan of the editor; shift (days, can be negative) moves the bar or milestone like dragging it (skips weekends if workdays, and holidays; if it falls before its predecessors it removes after; keeps the duration); start and/or end are ISO dates YYYY-MM-DD and do not combine with shift: moving start respects dependencies like dragging, and end changes the duration (removes end), one day minimum; milestones only accept start. ' +
  'baseline {op: save|clear}: saves the drawn dates of all tasks as the baseline (fails if the plan does not resolve) or deletes it. ' +
  'marker {op, marker?, date?, label?, color?, shift?}: vertical date markers; op add creates one (date, label and color optional; by default the first date of the plan, "Deadline" and red), update changes date/label/color (color null removes the color), move moves it by shift days or to date, remove deletes the given marker. ' +
  'holiday {op: add|remove, day}: adds or removes a holiday YYYY-MM-DD; they are stored sorted and without repeats, and an empty list is deleted.';

interface ResolvedTask {
  path: string;
  id: string;
}

function resolveTask(doc: JsonObject, ref: string): ResolvedTask | Refusal {
  const target = resolveRef(doc, ref);
  if (isRefusal(target)) return { refused: `gantt_edit: ${target.refused}` };
  if (target.kind !== 'part' || !isTask(doc, target.path)) {
    return { refused: `gantt_edit: ${commandsTexts().gantt.notTask(ref)}` };
  }
  return { path: target.path, id: str(objectAt(doc, target.path)?.id) };
}

function resolveSection(doc: JsonObject, ref: string | number): { path: string; index: number } | Refusal {
  const raw = typeof ref === 'number' ? String(ref) : ref;
  const path = /^\d+$/.test(raw) ? `sections.${raw}` : raw;
  const match = /^sections\.(\d+)$/.exec(path);
  if (!match || !isSection(doc, path)) return { refused: `gantt_edit: ${commandsTexts().gantt.noSection(raw)}` };
  return { path, index: Number(match[1] ?? '') };
}

function resolveMarker(doc: JsonObject, ref: string | number): string | Refusal {
  const raw = typeof ref === 'number' ? String(ref) : ref;
  const path = /^\d+$/.test(raw) ? `markers.${raw}` : raw;
  if (!/^markers\.\d+$/.test(path) || objectAt(doc, path) === undefined) {
    return { refused: `gantt_edit: ${commandsTexts().gantt.noMarker(raw)}` };
  }
  return path;
}

function parseIsoDay(value: string, what: string): number | Refusal {
  if (!ISO.test(value)) return { refused: `gantt_edit: ${commandsTexts().gantt.dateFormat(what)}` };
  try {
    return parseDay(value);
  } catch {
    return { refused: `gantt_edit: ${commandsTexts().gantt.badDate(what, value)}` };
  }
}

/** Why a task did not move: the plan has no dates, or the new one cannot be written. */
const notMovedReason = (doc: JsonObject, otherwise: string): string => (resolveDoc(doc) ? commandsTexts().gantt.dateOutOfRange : otherwise);

function linkEdit(doc: JsonObject, args: ArgsOf<'link'>): CommandResult {
  const source = resolveTask(doc, args.from);
  if (isRefusal(source)) return refuse(source.refused);
  const target = resolveTask(doc, args.to);
  if (isRefusal(target)) return refuse(target.refused);
  const targetTask = objectAt(doc, target.path);
  const existed = targetTask !== undefined && afterOf(targetTask).includes(source.id);
  const edit = toggleLink(doc, source.path, target.path);
  if (typeof edit === 'string') return refuse(edit);
  const t = commandsTexts().gantt;
  const summary = existed ? t.removedLink(source.id, target.id) : t.addedLink(source.id, target.id);
  return edited(doc, edit.doc, edit.paths, summary, nodeSelection(edit.paths));
}

function moveEdit(doc: JsonObject, args: ArgsOf<'move'>): CommandResult {
  const target = resolveTask(doc, args.task);
  if (isRefusal(target)) return refuse(target.refused);
  const section = resolveSection(doc, args.section);
  if (isRefusal(section)) return refuse(section.refused);
  const t = commandsTexts().gantt;
  let next = doc;
  let shifted = false;
  const days = args.shift;
  if (days !== undefined && days !== 0) {
    const plan = planMove(doc, target.path, days);
    if (!plan) return refuse(`gantt_edit: ${notMovedReason(doc, t.notMovedInTime)}`);
    if (plan.shift !== 0) {
      next = plan.doc;
      shifted = true;
    }
  }
  const moved = moveTask(next, target.path, section.index, args.index);
  if (typeof moved === 'string') return refuse(moved);
  if (moved) {
    const summary = shifted ? t.movedAndShifted(target.id, days ?? 0, `sections.${section.index}.tasks.${args.index}`) : t.movedToSection(target.id, section.index, args.index);
    return edited(doc, moved.doc, moved.paths, summary, nodeSelection(moved.paths));
  }
  if (next !== doc) return edited(doc, next, [target.path], t.shifted(target.id, days ?? 0), nodeSelection([target.path]));
  return edited(doc, doc, [target.path], t.movedToSection(target.id, section.index, args.index));
}

function progressEdit(doc: JsonObject, args: ArgsOf<'progress'>): CommandResult {
  const target = resolveTask(doc, args.task);
  if (isRefusal(target)) return refuse(target.refused);
  if (objectAt(doc, target.path)?.milestone === true) {
    return refuse(`gantt_edit: ${commandsTexts().gantt.milestoneProgress(target.id)}`);
  }
  const pct = progressStep(args.pct);
  const edit = setProgress(doc, target.path, args.pct);
  const summary = commandsTexts().gantt.progress(target.id, pct);
  if (!edit) return edited(doc, doc, [target.path], summary);
  return edited(doc, edit.doc, edit.paths, summary, nodeSelection(edit.paths));
}

function addTaskEdit(doc: JsonObject, args: ArgsOf<'add_task'>): CommandResult {
  const section = resolveSection(doc, args.section);
  if (isRefusal(section)) return refuse(section.refused);
  const t = commandsTexts().gantt;
  const { day, start, label } = args;
  if (day !== undefined && start !== undefined) return refuse(`gantt_edit: ${t.dayOrStartNotBoth}`);
  if (day === undefined && start === undefined) return refuse(`gantt_edit: ${t.dayOrStart}`);
  let dayNumber: number;
  if (day !== undefined) dayNumber = day;
  else {
    const parsed = parseIsoDay(start ?? '', 'start');
    if (isRefusal(parsed)) return refuse(parsed.refused);
    dayNumber = parsed;
  }
  if (!isWritable(dayNumber)) return refuse(`gantt_edit: ${t.dateOutOfRange}`);
  const edit = addTaskAt(doc, section.index, dayNumber);
  if (!edit) return refuse(`gantt_edit: ${Array.isArray(objectAt(doc, section.path)?.tasks) ? t.dateOutOfRange : t.notAddedToSection(section.index)}`);
  const path = edit.paths[0];
  if (path === undefined) return refuse(`gantt_edit: ${t.taskNotAdded}`);
  const next = label === undefined ? edit.doc : patchAt(edit.doc, path, { name: label });
  const task = objectAt(next, path);
  const name = str(task?.name) || str(task?.id);
  return edited(doc, next, [path], t.addedTask(name, section.index), nodeSelection([path]));
}

function collapseEdit(doc: JsonObject, args: ArgsOf<'collapse'>): CommandResult {
  const sectionRef = args.section;
  const taskRef = args.task;
  const t = commandsTexts().gantt;
  if ((sectionRef === undefined) === (taskRef === undefined)) return refuse(`gantt_edit: ${t.sectionOrTaskOnlyOne}`);
  let sectionPath: string;
  if (taskRef !== undefined) {
    const target = resolveTask(doc, taskRef);
    if (isRefusal(target)) return refuse(target.refused);
    const match = TASK.exec(target.path);
    if (!match) return refuse(`gantt_edit: ${t.notTask(taskRef)}`);
    sectionPath = `sections.${match[1] ?? ''}`;
  } else {
    if (sectionRef === undefined) return refuse(`gantt_edit: ${t.sectionOrTask}`);
    const section = resolveSection(doc, sectionRef);
    if (isRefusal(section)) return refuse(section.refused);
    sectionPath = section.path;
  }
  if (args.collapsed === undefined) {
    const edit = toggleCollapsed(doc, sectionPath);
    if (!edit) return refuse(`gantt_edit: ${t.notCollapsed(sectionPath)}`);
    return edited(doc, edit.doc, edit.paths, t.toggledCollapse(sectionPath), nodeSelection(edit.paths));
  }
  const next = patchAt(doc, sectionPath, { collapsed: args.collapsed ? true : undefined });
  const summary = args.collapsed ? t.collapsed(sectionPath) : t.expanded(sectionPath);
  return edited(doc, next, [sectionPath], summary, nodeSelection([sectionPath]));
}

function datesEdit(doc: JsonObject, args: ArgsOf<'dates'>): CommandResult {
  const target = resolveTask(doc, args.task);
  if (isRefusal(target)) return refuse(target.refused);
  const t = commandsTexts().gantt;
  const { start, end, shift } = args;
  if (shift !== undefined) {
    if (start !== undefined || end !== undefined) return refuse(`gantt_edit: ${t.shiftOrDates}`);
    const plan = planMove(doc, target.path, shift);
    if (!plan) return refuse(`gantt_edit: ${notMovedReason(doc, t.notMoved)}`);
    return edited(doc, plan.doc, [target.path], t.shifted(target.id, shift), nodeSelection([target.path]));
  }
  if (start === undefined && end === undefined) return refuse(`gantt_edit: ${t.needsDates}`);
  let next = doc;
  const changes: string[] = [];
  if (start !== undefined) {
    const day = parseIsoDay(start, 'start');
    if (isRefusal(day)) return refuse(day.refused);
    const all = resolveDoc(next);
    const task = objectAt(next, target.path);
    const res = all && task ? all.get(str(task.id)) : undefined;
    if (!res) return refuse(`gantt_edit: ${t.notMoved}`);
    const plan = planMove(next, target.path, day - shownDay(res));
    if (!plan) return refuse(`gantt_edit: ${t.dateOutOfRange}`);
    if (plan.shift !== 0) next = plan.doc;
    changes.push(t.startChange(start));
  }
  if (end !== undefined) {
    const day = parseIsoDay(end, 'end');
    if (isRefusal(day)) return refuse(day.refused);
    const all = resolveDoc(next);
    const task = objectAt(next, target.path);
    const res = all && task ? all.get(str(task.id)) : undefined;
    if (!res) return refuse(`gantt_edit: ${t.datesNotChanged}`);
    if (res.task.milestone === true) {
      return refuse(`gantt_edit: ${t.milestoneNoEnd(target.id)}`);
    }
    const plan = planResize(next, target.path, day - (res.end - 1));
    if (!plan) return refuse(`gantt_edit: ${t.taskTooLong}`);
    if (plan.shift !== 0) next = plan.doc;
    changes.push(t.endChange(end));
  }
  return edited(doc, next, [target.path], t.changedDates(target.id, changes.join(', ')), nodeSelection([target.path]));
}

function baselineEdit(doc: JsonObject, args: ArgsOf<'baseline'>): CommandResult {
  const t = commandsTexts().gantt;
  if (args.op === 'save') {
    const next = saveBaseline(doc);
    if (!next) return refuse(t.baselineNotSaved);
    return edited(doc, next, [], t.savedBaseline);
  }
  const next = clearBaseline(doc);
  return edited(doc, next ?? doc, [], t.clearedBaseline);
}

function markerPatchOf(args: { date?: string; label?: string; color?: MarkerPatch['color'] | null }): MarkerPatch | Refusal {
  const patch: MarkerPatch = {};
  if (args.date !== undefined) {
    const day = parseIsoDay(args.date, 'date');
    if (isRefusal(day)) return day;
    patch.date = args.date;
  }
  if (args.label !== undefined) patch.label = args.label;
  if (args.color !== undefined) patch.color = args.color === null ? undefined : args.color;
  return patch;
}

function markerEdit(doc: JsonObject, args: ArgsOf<'marker'>): CommandResult {
  const t = commandsTexts().gantt;
  if (args.op === 'add') {
    const added = addMarker(doc);
    if (!added) return refuse(`gantt_edit: ${t.markerNotAdded}`);
    const path = added.paths[0];
    if (path === undefined) return refuse(`gantt_edit: ${t.markerNotAdded}`);
    const patch = markerPatchOf(args);
    if (isRefusal(patch)) return refuse(patch.refused);
    const next = Object.keys(patch).length > 0 ? patchMarker(added.doc, path, patch) : added.doc;
    const marker = objectAt(next, path);
    const label = str(marker?.label) || str(marker?.date);
    return edited(doc, next, [path], t.addedMarker(label));
  }
  if (args.marker === undefined) return refuse(`gantt_edit: ${t.needsMarker}`);
  const path = resolveMarker(doc, args.marker);
  if (isRefusal(path)) return refuse(path.refused);
  if (args.op === 'update') {
    const hasDate = args.date !== undefined;
    const hasLabel = args.label !== undefined;
    const hasColor = args.color !== undefined;
    if (!hasDate && !hasLabel && !hasColor) return refuse(`gantt_edit: ${t.needsMarkerField}`);
    const patch = markerPatchOf(args);
    if (isRefusal(patch)) return refuse(patch.refused);
    const next = patchMarker(doc, path, patch);
    return edited(doc, next, [path], t.editedMarker(path));
  }
  if (args.op === 'move') {
    const hasDate = args.date !== undefined;
    const hasShift = args.shift !== undefined;
    if (hasDate === hasShift) return refuse(`gantt_edit: ${t.dateOrShiftOnlyOne}`);
    if (args.shift !== undefined) {
      const from = parseIsoDay(str(objectAt(doc, path)?.date), t.currentMarkerDate);
      if (isRefusal(from)) return refuse(from.refused);
      const plan = planMarkerMove(doc, path, args.shift);
      if (!plan) return refuse(`gantt_edit: ${t.dateOutOfRange}`);
      return edited(doc, plan.doc, [path], t.shiftedMarker(path, args.shift), nodeSelection([path]));
    }
    const date = args.date;
    if (date === undefined) return refuse(`gantt_edit: ${t.dateOrShift}`);
    const day = parseIsoDay(date, 'date');
    if (isRefusal(day)) return refuse(day.refused);
    const current = parseIsoDay(str(objectAt(doc, path)?.date), t.currentMarkerDate);
    if (isRefusal(current)) return refuse(current.refused);
    const plan = planMarkerMove(doc, path, day - current);
    if (!plan) return refuse(`gantt_edit: ${t.markerNotMoved(path)}`);
    return edited(doc, plan.doc, [path], t.movedMarker(path, date), nodeSelection([path]));
  }
  const next = gantt.remove(doc, [path]);
  return edited(doc, next, [path], t.removedMarker(path));
}

function holidayEdit(doc: JsonObject, args: ArgsOf<'holiday'>): CommandResult {
  const day = parseIsoDay(args.day, 'day');
  if (isRefusal(day)) return refuse(day.refused);
  if (args.op === 'add') {
    const next = addHoliday(doc, args.day);
    return edited(doc, next, ['holidays'], commandsTexts().gantt.addedHoliday(args.day));
  }
  const next = removeHoliday(doc, args.day);
  return edited(doc, next, ['holidays'], commandsTexts().gantt.removedHoliday(args.day));
}

export const ganttEditCommand = defineCommand({
  name: 'gantt_edit',
  title: 'Edit Gantt chart',
  description: DESCRIPTION,
  args: GanttArgsSchema,
  toolShape: GanttMcpShape,
  scope: 'diagram',
  types: ['gantt'],
  run(doc, args) {
    if (doc.type !== 'gantt') {
      return refuse(`gantt_edit: ${commandsTexts().gantt.notGantt}`);
    }
    switch (args.action) {
      case 'link':
        return linkEdit(doc, args);
      case 'move':
        return moveEdit(doc, args);
      case 'progress':
        return progressEdit(doc, args);
      case 'add_task':
        return addTaskEdit(doc, args);
      case 'collapse':
        return collapseEdit(doc, args);
      case 'dates':
        return datesEdit(doc, args);
      case 'baseline':
        return baselineEdit(doc, args);
      case 'marker':
        return markerEdit(doc, args);
      case 'holiday':
        return holidayEdit(doc, args);
    }
  },
});

export const GANTT_COMMANDS: readonly Command[] = [ganttEditCommand];
