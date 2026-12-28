import { describe, expect, it } from 'vitest';
import { parseOak, toOak } from 'oak-format/engine/dsl/index.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt, objectAt } from 'oak-format/engine/model/path.js';
import { objects, str } from 'oak-format/engine/model/parts/common.js';
import { addHoliday, addMarker, gantt, patchMarker, removeHoliday } from './gantt.js';
import { durationText, planMarkerMove, planMove, planResize, resolveDoc, snapDay } from './gantt-dates.js';
import { partKind, PARTS } from './index.js';
import { calendarOf, isoDay, parseDay } from 'oak-format/engine/render/gantt-calendar.js';

const CAL = calendarOf(false);
const WORK = calendarOf(true);

const plan = (extra: JsonObject = {}): JsonObject => ({
  type: 'gantt',
  title: 'Plan',
  sections: [
    {
      title: 'Diseño',
      tasks: [
        { id: 'a', name: 'A', start: '2026-12-07', duration: '1w' },
        { id: 'b', name: 'B', after: 'a', duration: '3d' },
        { id: 'm', name: 'Listo', after: 'b', milestone: true },
      ],
    },
    { title: 'Obra', tasks: [{ id: 'c', name: 'C', after: ['a', 'm'], end: '2026-12-31' }] },
  ],
  ...extra,
});

const ids = (d: JsonObject, s = 0): string[] => objects(objectAt(d, `sections.${s}`)?.tasks).map((t) => str(t.id));
const shown = (d: JsonObject, id: string): { start: string; end: string } => {
  const r = resolveDoc(d)?.get(id);
  if (!r) throw new Error(`sin ${id}`);
  return { start: isoDay(r.task.milestone ? r.start - 1 : r.start), end: isoDay(Math.max(r.start, r.end) - 1) };
};

describe('gantt dates', () => {
  it('snaps to whole days and skips weekends in the drag direction', () => {
    const fri = parseDay('2026-12-11');
    expect(snapDay(fri, 0.4, CAL)).toBe(fri);
    expect(isoDay(snapDay(fri, 1.2, CAL))).toBe('2026-12-12');
    expect(isoDay(snapDay(fri, 1, WORK))).toBe('2026-12-14');
    expect(isoDay(snapDay(parseDay('2026-12-14'), -1, WORK))).toBe('2026-12-11');
  });

  it('skips holidays when snapping and moving', () => {
    const xmas = calendarOf(true, ['2026-12-25']);
    expect(isoDay(snapDay(parseDay('2026-12-24'), 1, xmas))).toBe('2026-12-28');
    expect(isoDay(snapDay(parseDay('2026-12-28'), -1, xmas))).toBe('2026-12-24');
  });

  it('writes weeks only for whole weeks of a task that used them', () => {
    expect(durationText(14, CAL, true)).toBe('2w');
    expect(durationText(10, WORK, true)).toBe('2w');
    expect(durationText(10, CAL, true)).toBe('10d');
    expect(durationText(14, CAL, false)).toBe('14d');
  });

  it('moves a task, keeping `after` while it stays after its predecessors', () => {
    const later = planMove(plan(), 'sections.0.tasks.1', 2);
    expect(later?.shift).toBe(2);
    expect(objectAt(later?.doc ?? {}, 'sections.0.tasks.1')).toMatchObject({ after: 'a', start: '2026-12-16' });
    expect(shown(later?.doc ?? {}, 'b').start).toBe('2026-12-16');

    const earlier = planMove(plan(), 'sections.0.tasks.1', -3);
    const b = objectAt(earlier?.doc ?? {}, 'sections.0.tasks.1');
    expect(b?.after).toBeUndefined();
    expect(b?.start).toBe('2026-12-11');
    expect(planMove(plan(), 'sections.0.tasks.1', 0.3)).toEqual({ shift: 0, doc: plan() });
  });

  it('never lands on a weekend in workdays mode and keeps the drawn length of tasks with an end', () => {
    const doc = plan({ workdays: true });
    expect(shown(doc, 'a')).toEqual({ start: '2026-12-07', end: '2026-12-11' });
    const r = planMove(doc, 'sections.0.tasks.0', 5);
    expect(r?.shift).toBe(7);
    expect(shown(r?.doc ?? {}, 'a')).toEqual({ start: '2026-12-14', end: '2026-12-18' });

    const c = planMove(plan(), 'sections.1.tasks.0', 1);
    const before = shown(plan(), 'c');
    const after = shown(c?.doc ?? {}, 'c');
    expect(after.start).toBe(isoDay(parseDay(before.start) + 1));
    expect(after.end).toBe('2027-01-01');
  });

  it('moves milestones by their date', () => {
    expect(shown(plan(), 'm').start).toBe('2026-12-16');
    const r = planMove(plan(), 'sections.0.tasks.2', 1);
    expect(objectAt(r?.doc ?? {}, 'sections.0.tasks.2')).toMatchObject({ after: 'b', start: '2026-12-17' });
    expect(shown(r?.doc ?? {}, 'm').start).toBe('2026-12-17');
    expect(planResize(plan(), 'sections.0.tasks.2', 3)).toBeUndefined();
  });

  it('resizes from the right edge: at least one day, duration in days or whole weeks, no end', () => {
    const longer = planResize(plan(), 'sections.0.tasks.0', 7);
    expect(getAt(longer?.doc ?? {}, 'sections.0.tasks.0.duration')).toBe('2w');
    const shorter = planResize(plan(), 'sections.0.tasks.0', -20);
    expect(shorter?.shift).toBe(-6);
    expect(getAt(shorter?.doc ?? {}, 'sections.0.tasks.0.duration')).toBe('1d');
    const ended = planResize(plan(), 'sections.1.tasks.0', 1);
    expect(objectAt(ended?.doc ?? {}, 'sections.1.tasks.0')?.end).toBeUndefined();
    expect(shown(ended?.doc ?? {}, 'c').end).toBe('2027-01-01');
  });

  it('counts workdays when resizing in workdays mode', () => {
    const r = planResize(plan({ workdays: true }), 'sections.0.tasks.0', 2);
    expect(r?.shift).toBe(0);
    const w = planResize(plan({ workdays: true }), 'sections.0.tasks.0', 3);
    expect(getAt(w?.doc ?? {}, 'sections.0.tasks.0.duration')).toBe('6d');
    expect(shown(w?.doc ?? {}, 'a').end).toBe('2026-12-14');
  });
});

describe('gantt parts', () => {
  it('is registered and knows its roles', () => {
    expect(partKind(plan())).toBe('gantt');
    expect(PARTS.gantt).toBe(gantt);
    expect(gantt.role(plan(), '')).toBe('root');
    expect(gantt.role(plan(), 'sections.1')).toBe('section');
    expect(gantt.role(plan(), 'sections.0.tasks.0')).toBe('task');
    expect(gantt.role(plan(), 'sections.0.tasks.2')).toBe('milestone');
    expect(gantt.role(plan(), 'sections.0.tasks.9')).toBeUndefined();
    expect(gantt.name(plan(), 'sections.1')).toBe('Obra');
    expect(gantt.name(plan(), 'sections.0.tasks.2')).toBe('Listo');
  });

  it('adds tasks after the selection, chained with `after`', () => {
    const r = gantt.add(plan(), 'task', ['sections.0.tasks.0']);
    expect(r?.paths).toEqual(['sections.0.tasks.1']);
    expect(objectAt(r?.doc ?? {}, 'sections.0.tasks.1')).toEqual({ id: 'tarea', name: 'Nueva tarea', after: 'a', duration: '5d' });
    const end = gantt.add(plan(), 'milestone', ['sections.0']);
    expect(end?.paths).toEqual(['sections.0.tasks.3']);
    expect(objectAt(end?.doc ?? {}, 'sections.0.tasks.3')).toEqual({ id: 'hito', name: 'Nuevo hito', after: 'm', milestone: true });
    expect(gantt.add(plan(), 'task', [])?.paths).toEqual(['sections.1.tasks.1']);
  });

  it('adds a section with one task after the last one', () => {
    const r = gantt.add(plan(), 'section', ['sections.0.tasks.1']);
    expect(r?.paths).toEqual(['sections.1']);
    expect(objectAt(r?.doc ?? {}, 'sections.1')).toEqual({ title: 'Nueva sección', tasks: [{ id: 'tarea', name: 'Nueva tarea', after: 'c', duration: '5d' }] });
  });

  it('never removes the only task', () => {
    const solo: JsonObject = { type: 'gantt', today: '2026-12-14', sections: [{ title: 'S', tasks: [{ id: 'x', name: 'X', milestone: true, start: '2026-12-20' }] }] };
    const r = gantt.remove(solo, ['sections.0.tasks.0']);
    expect(r).toBe(solo);
  });

  it('removes tasks and their references, keeping orphans where they were drawn', () => {
    const before = shown(plan(), 'b');
    const r = gantt.remove(plan(), ['sections.0.tasks.0']);
    expect(ids(r)).toEqual(['b', 'm']);
    expect(objectAt(r, 'sections.0.tasks.0')).toMatchObject({ start: before.start });
    expect(objectAt(r, 'sections.0.tasks.0')?.after).toBeUndefined();
    expect(objectAt(r, 'sections.1.tasks.0')?.after).toBe('m');
    expect(resolveDoc(r)).toBeDefined();
  });

  it('removes a section with its last task, but never the last section', () => {
    const r = gantt.remove(plan(), ['sections.1.tasks.0']);
    expect(objects(r.sections)).toHaveLength(1);
    const all = gantt.remove(plan(), ['sections.0', 'sections.1']);
    expect(all).toEqual(plan());
  });

  it('duplicates tasks and sections with fresh ids', () => {
    const t = gantt.duplicate(plan(), ['sections.0.tasks.1']);
    expect(t?.paths).toEqual(['sections.0.tasks.2']);
    expect(objectAt(t?.doc ?? {}, 'sections.0.tasks.2')).toMatchObject({ id: 'b-2', after: 'a' });
    const s = gantt.duplicate(plan(), ['sections.0']);
    expect(s?.paths).toEqual(['sections.1']);
    expect(ids(s?.doc ?? {}, 1)).toEqual(['a-2', 'b-2', 'm-2']);
    expect(getAt(s?.doc ?? {}, 'sections.1.tasks.1.after')).toBe('a-2');
    expect(resolveDoc(s?.doc ?? {})).toBeDefined();
  });

  it('renames a task id everywhere it is referenced', () => {
    const r = gantt.rename(plan(), 'sections.0.tasks.0', 'id', 'diseno');
    if (typeof r === 'string') throw new Error(r);
    expect(getAt(r, 'sections.0.tasks.1.after')).toBe('diseno');
    expect(getAt(r, 'sections.1.tasks.0.after')).toEqual(['diseno', 'm']);
    expect(gantt.rename(plan(), 'sections.0.tasks.0', 'id', 'b')).toBe('Ya existe «b».');
  });

  it('offers as predecessors every task that does not depend on this one', () => {
    expect(gantt.refs(plan(), 'sections.0.tasks.1', 'after')).toEqual(['a']);
    expect(gantt.refs(plan(), 'sections.0.tasks.0', 'after')).toEqual([]);
    expect(gantt.refs(plan(), 'sections.1.tasks.0', 'after')).toEqual(['a', 'b', 'm']);
  });

  it('round-trips an edit through the .oak codec', () => {
    const edited = planMove(plan(), 'sections.0.tasks.1', 2)?.doc ?? {};
    const text = toOak(edited);
    expect(text).toContain('2026-12-16');
    expect(parseOak(text).data).toEqual(edited);
  });
});

describe('gantt holidays and date markers', () => {
  const marked = (): JsonObject => plan({ markers: [{ date: '2026-12-18', label: 'Entrega' }, { date: '2026-12-24', label: 'Cierre', color: 'blue' }] });

  it('keeps holidays sorted and unique, ignores incomplete dates and drops the key when empty', () => {
    let d = addHoliday(plan(), '2026-12-25');
    d = addHoliday(d, '2026-12-08');
    expect(addHoliday(d, '2026-12-25')).toBe(d);
    expect(addHoliday(d, '0002-12-25x')).toBe(d);
    expect(d.holidays).toEqual(['2026-12-08', '2026-12-25']);
    d = removeHoliday(removeHoliday(d, '2026-12-08'), '2026-12-25');
    expect('holidays' in d).toBe(false);
  });

  it('selects markers, names them and removes them, dropping the empty list', () => {
    const d = marked();
    expect(gantt.role(d, 'markers.1')).toBe('marker');
    expect(gantt.role(d, 'markers.2')).toBeUndefined();
    expect(gantt.name(d, 'markers.0')).toBe('Entrega');
    const one = gantt.remove(d, ['markers.0']);
    expect(one.markers).toEqual([{ date: '2026-12-24', label: 'Cierre', color: 'blue' }]);
    expect('markers' in gantt.remove(one, ['markers.0'])).toBe(false);
    expect(gantt.duplicate(d, ['markers.0'])).toBeUndefined();
  });

  it('adds a marker on the plan start and edits it, red being the default colour', () => {
    const added = addMarker(plan());
    expect(added?.paths).toEqual(['markers.0']);
    expect(added?.doc.markers).toEqual([{ date: '2026-12-07', label: 'Fecha límite' }]);
    let d = patchMarker(marked(), 'markers.1', { color: 'red', label: '', date: '2026-12' });
    expect(objectAt(d, 'markers.1')).toEqual({ date: '2026-12-24', label: '' });
    d = patchMarker(d, 'markers.1', { color: 'amber', date: '2026-12-23' });
    expect(objectAt(d, 'markers.1')).toEqual({ date: '2026-12-23', label: '', color: 'amber' });
    expect(patchMarker(d, 'sections.0', { label: 'x' })).toBe(d);
  });

  it('moves a marker by whole days onto any day, weekends and holidays included', () => {
    const d = { ...marked(), workdays: true, holidays: ['2026-12-19'] };
    const sat = planMarkerMove(d, 'markers.0', 1.4);
    expect(sat?.shift).toBe(1);
    expect(getAt(sat?.doc ?? {}, 'markers.0.date')).toBe('2026-12-19');
    expect(getAt(planMarkerMove(d, 'markers.0', -3)?.doc ?? {}, 'markers.0.date')).toBe('2026-12-15');
    expect(planMarkerMove(d, 'markers.0', 0.3)).toEqual({ shift: 0, doc: d });
    expect(planMarkerMove({ ...d, markers: [{ date: '2026-13-01', label: 'x' }] }, 'markers.0', 2)).toBeUndefined();
  });

  it('round-trips holidays, markers, colours and labels through the .oak codec', () => {
    const d = plan({
      holidays: ['2026-12-08'],
      summaries: true,
      critical: true,
      barText: 'owner',
      markers: [{ date: '2026-12-18', label: 'Entrega', color: 'amber' }],
    });
    const edited = patchMarker(addHoliday(d, '2026-12-25'), 'markers.0', { color: undefined });
    const sec = objectAt(edited, 'sections.0');
    const task = objectAt(edited, 'sections.0.tasks.0');
    if (sec) sec.color = 'blue';
    if (task) Object.assign(task, { color: 'green', label: 'Ana' });
    const text = toOak(edited);
    expect(text).toContain('marker');
    expect(parseOak(text).data).toEqual(edited);
  });
});
