import { getAt, patchAt } from 'oak-format/engine/model/path.js';
import { Button } from '../../ui/Button';
import { applyEdit } from '../edit';
import { HEADING, LANG, LEGEND, type FieldDef } from '../fields';
import { GanttRootExtra, MarkerExtra } from './GanttLists';
import type { PartExtraProps, PartViews } from './types';
import { inspectorTexts } from '../../../../../src/i18n/inspector.ts';

const texts = inspectorTexts();

const NAME: FieldDef = { k: 'name', label: texts.gantt.name, t: 'text' };
const ID: FieldDef = { k: 'id', label: texts.field.id, t: 'id' };
const AFTER: FieldDef = { k: 'after', label: texts.gantt.after, t: 'refs', scalar: true };
const LAG: FieldDef = { k: 'lag', label: texts.gantt.lag, t: 'text', half: true };
const OWNER: FieldDef = { k: 'owner', label: texts.gantt.owner, t: 'text' };
const COLOR: FieldDef = { k: 'color', label: texts.common.color, t: 'color', none: texts.gantt.noColor };
const LABEL: FieldDef = { k: 'label', label: texts.field.label, t: 'text' };
const STATUS: FieldDef = {
  k: 'status',
  label: texts.field.status,
  t: 'choice',
  options: texts.gantt.statuses,
  implied: 'planned',
  half: true,
};

const HINT = texts.gantt.hint;

/** Turns a milestone back into a task, giving it a duration when it has none (the schema needs one). */
function MilestoneExtra({ doc, path }: PartExtraProps) {
  const toTask = (): void => {
    const timed = getAt(doc, `${path}.duration`) !== undefined || getAt(doc, `${path}.end`) !== undefined;
    applyEdit((d) => patchAt(d, path, timed ? { milestone: undefined } : { milestone: undefined, duration: '5d' }));
  };
  return (
    <div className="px-3.5 pt-2.5">
      <Button onClick={toTask}>{texts.gantt.toTask}</Button>
    </div>
  );
}

export const ganttViews: PartViews = {
  root: {
    tag: texts.gantt.rootTag,
    fields: [
      ...HEADING,
      { k: 'today', label: texts.gantt.today, t: 'date', half: true },
      { k: 'scale', label: texts.gantt.scale, t: 'choice', options: texts.gantt.scales, implied: 'auto', half: true },
      { k: 'workdays', label: texts.gantt.workdays, t: 'check' },
      { k: 'summaries', label: texts.gantt.summaries, t: 'check' },
      { k: 'critical', label: texts.gantt.critical, t: 'check' },
      { k: 'workload', label: texts.gantt.workload, t: 'check' },
      { k: 'barText', label: texts.gantt.barText, t: 'choice', options: texts.gantt.barTexts, blank: texts.field.label },
      LANG,
      LEGEND,
    ],
    extra: GanttRootExtra,
    hint: HINT,
  },
  section: { tag: texts.gantt.sectionTag, fields: [{ k: 'title', label: texts.field.title, t: 'text' }, { k: 'collapsed', label: texts.gantt.collapsed, t: 'check' }, COLOR], hint: HINT },
  task: {
    tag: texts.gantt.taskTag,
    fields: [
      NAME,
      ID,
      { k: 'start', label: texts.gantt.start, t: 'date', half: true },
      { k: 'end', label: texts.gantt.end, t: 'date', half: true },
      AFTER,
      { k: 'duration', label: texts.gantt.duration, t: 'text', half: true },
      LAG,
      { k: 'milestone', label: texts.gantt.milestone, t: 'check', half: true },
      STATUS,
      { k: 'progress', label: texts.gantt.progress, t: 'num', min: 0, max: 100, step: 5, half: true },
      OWNER,
      LABEL,
      COLOR,
    ],
    hint: HINT,
  },
  milestone: {
    tag: texts.gantt.milestone,
    fields: [NAME, ID, { k: 'start', label: texts.gantt.date, t: 'date' }, AFTER, LAG, STATUS, OWNER, COLOR],
    extra: MilestoneExtra,
    hint: HINT,
  },
  marker: { tag: texts.gantt.markerTag, fields: [], extra: MarkerExtra, duplicable: false, hint: HINT },
};
