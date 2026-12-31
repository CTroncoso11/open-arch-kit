import { calendarOf, isoDay, lagDays, resolveTasks, type Calendar, type Resolved } from 'oak-format/engine/render/gantt-calendar.js';
import { criticalIds } from 'oak-format/engine/render/gantt-critical.js';
import type { GanttSpec, GanttTask } from 'oak-format/engine/types.js';
import type { Losses } from '../shared.js';
import { MermaidIds, baseLosses, indent, joinLines } from './common.js';
import { convertTexts } from '../../i18n/convert.js';

/** Words that Mermaid takes for a tag of the task and not for its id. */
const TAGS = ['active', 'done', 'crit', 'milestone', 'vert'];

/** The first day Mermaid should draw a task on when a lag delays it: Mermaid's `after` has no gap. */
function laggedStart(res: Resolved<GanttTask> | undefined, cal: Calendar): string | undefined {
  if (!res || res.task.after === undefined || lagDays(res.task.lag, cal) === 0) return undefined;
  return isoDay(res.task.milestone ? res.start - 1 : res.start);
}

function taskLine(t: GanttTask, ids: MermaidIds, losses: Losses, critical: boolean, lagged: string | undefined): string {
  let name = t.name;
  if (/[:#]/.test(name)) {
    name = name.replace(/[:#]/g, '-');
    losses.add(convertTexts().toGantt.reservedChars);
  }
  const parts: string[] = [];
  if (critical && t.status !== 'risk') parts.push('crit');
  if (t.status === 'done' || t.status === 'active') parts.push(t.status);
  else if (t.status === 'risk') parts.push('crit');
  else if (t.status === 'prop') losses.add(convertTexts().toGantt.proposed);
  if (t.milestone) parts.push('milestone');
  parts.push(ids.get(t.id));
  if (lagged !== undefined) {
    parts.push(lagged);
    losses.add(convertTexts().toGantt.lag);
  } else if (t.start !== undefined) parts.push(t.start);
  else if (t.after !== undefined) parts.push(`after ${(Array.isArray(t.after) ? t.after : [t.after]).map((a) => ids.get(a)).join(' ')}`);
  parts.push(t.duration ?? t.end ?? '0d');
  if (lagged === undefined && t.start !== undefined && t.after !== undefined) losses.add(convertTexts().toGantt.startAndAfter);
  if (t.duration !== undefined && t.end !== undefined) losses.add(convertTexts().toGantt.durationAndEnd);
  if (t.progress !== undefined) losses.add(convertTexts().toGantt.progress);
  if (t.owner !== undefined) losses.add(convertTexts().toGantt.owner);
  if (t.label !== undefined) losses.add(convertTexts().toGantt.label);
  return `${name} :${parts.join(', ')}`;
}

export function ganttToMermaid(spec: GanttSpec, losses: Losses): string {
  baseLosses(spec, losses, false);
  if (spec.today !== undefined) losses.add(convertTexts().toGantt.today);
  if (spec.scale !== 'auto') losses.add(convertTexts().toGantt.scale(spec.scale));
  if (spec.sections.some((s) => s.color !== undefined || s.tasks.some((t) => t.color !== undefined))) {
    losses.add(convertTexts().toGantt.colors);
  }
  if (spec.markers.length > 0) losses.add(convertTexts().toGantt.markers);
  if (spec.summaries) losses.add(convertTexts().toGantt.summaries);
  if (spec.barText !== 'label') losses.add(convertTexts().toGantt.barText(spec.barText));
  if (spec.sections.some((s) => s.collapsed)) losses.add(convertTexts().toGantt.collapsed);
  if (spec.baseline !== undefined && Object.keys(spec.baseline).length > 0) losses.add(convertTexts().toGantt.baseline);
  if (spec.workload) losses.add(convertTexts().toGantt.workload);
  const cal = calendarOf(spec.workdays, spec.holidays);
  const resolved = resolveTasks(spec.sections, cal);
  const critical = spec.critical ? criticalIds(resolved, cal) : new Set<string>();
  if (critical.size > 0) losses.add(convertTexts().toGantt.critical);
  const ids = new MermaidIds(spec.sections.flatMap((s) => s.tasks.map((t) => t.id)), TAGS);
  const out = ['gantt'];
  if (spec.title !== undefined) out.push(`${indent(1)}title ${spec.title}`);
  out.push(`${indent(1)}dateFormat YYYY-MM-DD`);
  const excludes = [...(spec.workdays ? ['weekends'] : []), ...spec.holidays];
  if (excludes.length > 0) out.push(`${indent(1)}excludes ${excludes.join(', ')}`);
  for (const section of spec.sections) {
    out.push(`${indent(1)}section ${section.title}`);
    for (const t of section.tasks) out.push(`${indent(2)}${taskLine(t, ids, losses, critical.has(t.id), laggedStart(resolved.get(t.id), cal))}`);
  }
  ids.report(losses);
  return joinLines(out);
}
