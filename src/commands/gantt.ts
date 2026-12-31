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
const TASK_REF_HELP = 'Id de la tarea tal como aparece en el JSON, o su ruta JSON "sections.N.tasks.M".';
const SECTION_REF_HELP = 'Sección destino: índice 0-based o ruta JSON "sections.N".';
const MARKER_REF_HELP = 'Hito de fecha: ruta JSON "markers.N" o índice 0-based.';

const TaskRef = z.string().min(1).describe(TASK_REF_HELP);
const SectionRef = z.union([z.number().int().min(0), z.string().min(1)]).describe(SECTION_REF_HELP);
const MarkerRef = z.union([z.string().min(1), z.number().int().min(0)]).describe(MARKER_REF_HELP);
const Shift = z.number({ error: () => commandsTexts().gantt.shiftNumber }).describe('Días a desplazar (puede ser negativo).');
const IsoDate = z.string().min(1).describe('Fecha ISO YYYY-MM-DD.');
const MarkerColor = ShapeColorSchema.nullable().optional().describe('Color del hito; null quita el color (queda rojo).');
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
      section: z.number().int().min(0).describe('Sección destino: índice 0-based.'),
      index: z.number().int().min(0).describe('Posición dentro de la sección, contada antes del movimiento.'),
      shift: Shift.optional().describe('Días que además se desplaza la tarea en el tiempo (opcional).'),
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
      day: z.number().int().describe('Día UTC (número de día) donde empieza la tarea; alternativa a start.').optional(),
      start: z.string().min(1).describe('Fecha de inicio YYYY-MM-DD; alternativa a day.').optional(),
      label: z.string().min(1).describe('Nombre visible de la tarea (campo name).').optional(),
    }),
    z.object({
      action: z.literal('collapse'),
      section: SectionRef.optional(),
      task: TaskRef.optional().describe('Tarea cuya sección se pliega o despliega; alternativa a section.'),
      collapsed: z.boolean().optional().describe('true pliega, false despliega; omitido alterna.'),
    }),
    z.object({
      action: z.literal('dates'),
      task: TaskRef,
      start: z.string().min(1).describe('Nueva fecha de inicio YYYY-MM-DD.').optional(),
      end: z.string().min(1).describe('Nueva fecha de fin YYYY-MM-DD.').optional(),
      shift: Shift.optional().describe('Desplaza la tarea N días como arrastrarla; no se combina con start/end.'),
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
      label: z.string().describe('Etiqueta visible del hito de fecha.').optional(),
      color: MarkerColor,
      shift: Shift.optional(),
    }),
    z.object({
      action: z.literal('holiday'),
      op: HolidayOp,
      day: z.string().min(1).describe('Fecha del feriado YYYY-MM-DD.'),
    }),
  ],
  { error: () => commandsTexts().gantt.badAction(GANTT_ACTIONS.join(', ')) },
);

type GanttArgs = z.output<typeof GanttArgsSchema>;
type ArgsOf<A extends GanttArgs['action']> = Extract<GanttArgs, { action: A }>;

const GanttMcpShape = {
  action: z.enum(GANTT_ACTIONS).describe('Acción a realizar sobre la carta Gantt.'),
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
  'Edita una carta Gantt (tipo gantt) como el editor; cada llamada es un solo paso deshacible. Las tareas se identifican por su id del JSON o por su ruta "sections.N.tasks.M"; las secciones por índice 0-based o ruta "sections.N"; los hitos de fecha por ruta "markers.N" o índice 0-based. Acciones (campo action): ' +
  'link {from, to}: alterna la dependencia en la que «to» depende de «from» (la agrega o, si ya existe, la quita conservando la fecha dibujada de «to»); rechaza enlaces a sí misma o que formen un ciclo. ' +
  'move {task, section, index, shift?}: cambia la tarea de fila colocándola en la sección destino en la posición index contada antes de quitar la tarea; nunca deja una sección sin tareas. shift opcional (días) además la desplaza en el tiempo en el mismo paso, como arrastrar la barra en el lienzo. ' +
  'progress {task, pct}: fija el avance 0-100 redondeado a múltiplos de 5; 0 quita el avance; los hitos no tienen avance. ' +
  'add_task {section, day o start, label?}: agrega al final de la sección una tarea nueva de 5 días con id nuevo; day es el número de día UTC y start una fecha ISO YYYY-MM-DD; si cae en día no hábil empieza el siguiente día hábil; label llena el nombre (campo name). ' +
  'collapse {section o task, collapsed?}: pliega o despliega la sección indicada (o la sección de task); collapsed true pliega, false despliega y omitido alterna, como doble clic en el título. ' +
  'dates {task, start?, end?, shift?}: usa el plan de fechas del editor; shift (días, puede ser negativo) mueve la barra o hito como arrastrarlo (salta fines de semana si workdays y feriados; si cae antes de sus predecesoras quita after; conserva la duración); start y/o end son fechas ISO YYYY-MM-DD y no se combinan con shift: mover start respeta dependencias como el arrastre y end cambia la duración (quita end), mínimo un día; los hitos solo aceptan start. ' +
  'baseline {op: save|clear}: guarda las fechas dibujadas de todas las tareas como línea base (falla si el plan no resuelve) o la borra. ' +
  'marker {op, marker?, date?, label?, color?, shift?}: hitos de fecha verticales; op add crea uno (date, label y color opcionales; por omisión fecha inicial del plan, «Fecha límite» y rojo), update cambia date/label/color (color null quita el color), move lo mueve con shift días o a date, remove lo elimina indicando marker. ' +
  'holiday {op: add|remove, day}: agrega o quita un feriado YYYY-MM-DD; se guardan ordenados y sin repetir, y al quedar vacíos se borra la lista.';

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
  title: 'Editar carta Gantt',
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
