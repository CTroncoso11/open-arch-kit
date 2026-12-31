import { describe, expect, it } from 'vitest';
import { parseDay } from 'oak-format/engine/render/gantt-calendar.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt, objectAt } from 'oak-format/engine/model/path.js';
import { objects, str } from 'oak-format/engine/model/parts/common.js';
import { renderDiagram } from 'oak-format/engine/render/index.js';
import { readDiagram } from 'oak-format/engine/read-diagram.js';
import { langFrom } from 'oak-format/engine/i18n/lang.js';
import { ganttEditCommand } from './gantt.js';
import type { CommandCtx, CommandResult } from './types.js';

const CTX: CommandCtx = { boxes: {}, now: '2026-12-21T10:00:00.000Z', author: { name: 'Agente', agent: true } };

const run = (doc: JsonObject, args: unknown): CommandResult => ganttEditCommand.execute(doc, args, CTX);

function changed(r: CommandResult): JsonObject {
  if (r.refused !== undefined) throw new Error(r.refused);
  if (!r.doc) throw new Error(`sin cambios: ${r.summary}`);
  return r.doc;
}

function expectNoChange(r: CommandResult): void {
  expect(r.refused).toBeUndefined();
  expect(r.doc).toBeUndefined();
  expect(r.touched).toEqual([]);
  expect(r.summary).toMatch(/^Sin cambios: /);
}

const PLAN = (extra: JsonObject = {}): JsonObject => ({
  type: 'gantt',
  title: 'Plan',
  today: '2026-12-14',
  sections: [
    {
      title: 'Diseño',
      tasks: [
        { id: 'a', name: 'A', start: '2026-12-07', duration: '1w' },
        { id: 'b', name: 'B', after: 'a', lag: '2d', duration: '3d' },
        { id: 'm', name: 'Listo', after: 'b', milestone: true },
      ],
    },
    { title: 'Obra', tasks: [{ id: 'c', name: 'C', start: '2026-12-21', duration: '2d' }] },
  ],
  markers: [{ date: '2026-12-18', label: 'Entrega' }],
  ...extra,
});

const idsOf = (doc: JsonObject, section: number): string[] =>
  objects(objectAt(doc, `sections.${section}`)?.tasks).map((task) => str(task.id));

describe('gantt_edit metadata', () => {
  it('is a diagram command only for gantt diagrams with a Spanish description of every action', () => {
    expect(ganttEditCommand.name).toBe('gantt_edit');
    expect(ganttEditCommand.title).toBe('Editar carta Gantt');
    expect(ganttEditCommand.scope).toBe('diagram');
    expect(ganttEditCommand.types).toEqual(['gantt']);
    for (const action of ['link', 'move', 'progress', 'add_task', 'collapse', 'dates', 'baseline', 'marker', 'holiday']) {
      expect(ganttEditCommand.description).toContain(action);
    }
    expect(ganttEditCommand.description).toMatch(/un solo paso deshacible/);
    expect(Object.keys(ganttEditCommand.toolShape)).toEqual(expect.arrayContaining(['action', 'task', 'from', 'marker', 'day']));
  });

  it('refuses documents that are not a Gantt chart', () => {
    const flow: JsonObject = { type: 'flow', nodes: [], edges: [] };
    const r = run(flow, { action: 'baseline', op: 'save' });
    expect(r.refused).toMatch(/^gantt_edit: este documento no es una carta Gantt \(tipo gantt\)/);
    expect(r.touched).toEqual([]);
    expect(r.doc).toBeUndefined();
    expect(run(flow, { action: 'link', from: 'a', to: 'b' }).refused).toMatch(/carta Gantt/);
  });
});

describe('gantt_edit link', () => {
  it('adds a dependency by task ids, turning a single after into an array', () => {
    const r = run(PLAN(), { action: 'link', from: 'c', to: 'b' });
    const doc = changed(r);
    expect(getAt(doc, 'sections.0.tasks.1.after')).toEqual(['a', 'c']);
    expect(r.touched).toEqual(['sections.0.tasks.1']);
    expect(r.selection).toEqual({ kind: 'node', ids: ['sections.0.tasks.1'] });
  });

  it('accepts JSON paths and toggles an existing link off, keeping the drawn date', () => {
    const off = run(PLAN(), { action: 'link', from: 'sections.0.tasks.0', to: 'b' });
    const doc = changed(off);
    const task = objectAt(doc, 'sections.0.tasks.1');
    expect(task).not.toHaveProperty('after');
    expect(task).not.toHaveProperty('lag');
    expect(task?.start).toBe('2026-12-16');
    const added = run(PLAN(), { action: 'link', from: 'a', to: 'c' });
    expect(getAt(changed(added), 'sections.1.tasks.0.after')).toBe('a');
  });

  it('refuses self links, cycles and references that are not tasks', () => {
    expect(run(PLAN(), { action: 'link', from: 'a', to: 'a' }).refused).toBe('Una tarea no puede depender de sí misma.');
    expect(run(PLAN(), { action: 'link', from: 'm', to: 'a' }).refused).toMatch(/ciclo/);
    expect(run(PLAN(), { action: 'link', from: 'a', to: 'sections.0' }).refused).toMatch(/no es una tarea/);
    expect(run(PLAN(), { action: 'link', from: 'nada', to: 'a' }).refused).toMatch(/No existe/);
  });
});

describe('gantt_edit move', () => {
  it('moves a task to another section and reorders within a section', () => {
    const toOther = run(PLAN(), { action: 'move', task: 'a', section: 1, index: 0 });
    const doc = changed(toOther);
    expect(idsOf(doc, 0)).toEqual(['b', 'm']);
    expect(idsOf(doc, 1)).toEqual(['a', 'c']);
    expect(toOther.touched).toEqual(['sections.1.tasks.0']);
    expect(toOther.selection).toEqual({ kind: 'node', ids: ['sections.1.tasks.0'] });

    const reorder = run(PLAN(), { action: 'move', task: 'sections.0.tasks.0', section: 0, index: 2 });
    expect(idsOf(changed(reorder), 0)).toEqual(['b', 'a', 'm']);
  });

  it('moves the row and shifts the date in one step, like dragging the bar', () => {
    const r = run(PLAN(), { action: 'move', task: 'a', section: 0, index: 2, shift: 2 });
    const doc = changed(r);
    expect(idsOf(doc, 0)).toEqual(['b', 'a', 'm']);
    expect(getAt(doc, 'sections.0.tasks.1.start')).toBe('2026-12-09');
    expect(r.selection).toEqual({ kind: 'node', ids: ['sections.0.tasks.1'] });
  });

  it('reports no change when the task stays in the same slot and refuses leaving a section empty', () => {
    expectNoChange(run(PLAN(), { action: 'move', task: 'a', section: 0, index: 1 }));
    expect(run(PLAN(), { action: 'move', task: 'c', section: 0, index: 0 }).refused).toBe('Una sección no puede quedar sin tareas.');
    expect(run(PLAN(), { action: 'move', task: 'a', section: 9, index: 0 }).refused).toMatch(/no existe/);
  });
});

describe('gantt_edit progress', () => {
  it('sets progress rounded to steps of 5 and removes the key at 0', () => {
    const r = run(PLAN(), { action: 'progress', task: 'a', pct: 63 });
    const doc = changed(r);
    expect(getAt(doc, 'sections.0.tasks.0.progress')).toBe(65);
    expect(r.selection).toEqual({ kind: 'node', ids: ['sections.0.tasks.0'] });

    const zero = run({ ...doc, sections: [{ title: 'D', tasks: [{ id: 'a', name: 'A', start: '2026-12-07', duration: '1d', progress: 40 }] }] }, { action: 'progress', task: 'a', pct: 2 });
    expect(objectAt(changed(zero), 'sections.0.tasks.0')).not.toHaveProperty('progress');
  });

  it('reports no change for the same rounded value and refuses milestones and out-of-range percentages', () => {
    const once = changed(run(PLAN(), { action: 'progress', task: 'a', pct: 65 }));
    expectNoChange(run(once, { action: 'progress', task: 'a', pct: 64 }));
    expect(run(PLAN(), { action: 'progress', task: 'm', pct: 50 }).refused).toMatch(/hito/);
    expect(run(PLAN(), { action: 'progress', task: 'a', pct: 120 }).refused).toMatch(/pct/);
  });
});

describe('gantt_edit add_task', () => {
  it('adds a 5-day task on the next workday from an ISO start date and names it with label', () => {
    const r = run(PLAN({ workdays: true }), { action: 'add_task', section: 1, start: '2026-12-26', label: 'Revisión' });
    const doc = changed(r);
    expect(objectAt(doc, 'sections.1.tasks.1')).toEqual({ id: 'tarea', name: 'Revisión', start: '2026-12-28', duration: '5d' });
    expect(r.touched).toEqual(['sections.1.tasks.1']);
    expect(r.selection).toEqual({ kind: 'node', ids: ['sections.1.tasks.1'] });
  });

  it('accepts a UTC day number and a section path, without a label', () => {
    const r = run(PLAN({ workdays: true }), { action: 'add_task', section: 'sections.0', day: parseDay('2026-12-08') });
    const doc = changed(r);
    expect(objectAt(doc, 'sections.0.tasks.3')).toEqual({ id: 'tarea', name: 'Nueva tarea', start: '2026-12-08', duration: '5d' });
    expect(r.selection).toEqual({ kind: 'node', ids: ['sections.0.tasks.3'] });
  });

  it('validates day/start exclusivity, date validity and the target section', () => {
    expect(run(PLAN(), { action: 'add_task', section: 0 }).refused).toMatch(/day o start/i);
    expect(run(PLAN(), { action: 'add_task', section: 0, day: parseDay('2026-12-08'), start: '2026-12-08' }).refused).toMatch(/no ambos/);
    expect(run(PLAN(), { action: 'add_task', section: 0, start: '2026-02-30' }).refused).toMatch(/no es una fecha válida/);
    expect(run(PLAN(), { action: 'add_task', section: 7, start: '2026-12-08' }).refused).toMatch(/no existe/);
  });
});

describe('gantt_edit collapse', () => {
  it('toggles a section by index, path or task, and explicitly folds or unfolds it', () => {
    const toggled = run(PLAN(), { action: 'collapse', section: 1 });
    const doc = changed(toggled);
    expect(getAt(doc, 'sections.1.collapsed')).toBe(true);
    expect(toggled.selection).toEqual({ kind: 'node', ids: ['sections.1'] });

    const unfolded = run(doc, { action: 'collapse', task: 'c' });
    expect(objectAt(changed(unfolded), 'sections.1')).not.toHaveProperty('collapsed');

    const folded = run(PLAN(), { action: 'collapse', task: 'b', collapsed: true });
    expect(getAt(changed(folded), 'sections.0.collapsed')).toBe(true);
    const explicit = run(PLAN(), { action: 'collapse', section: 'sections.1', collapsed: true });
    expect(getAt(changed(explicit), 'sections.1.collapsed')).toBe(true);
  });

  it('reports no change when the section is already folded or unfolded and validates the target', () => {
    expectNoChange(run(PLAN(), { action: 'collapse', section: 1, collapsed: false }));
    const folded = changed(run(PLAN(), { action: 'collapse', section: 1, collapsed: true }));
    expectNoChange(run(folded, { action: 'collapse', section: 1, collapsed: true }));
    expect(run(PLAN(), { action: 'collapse' }).refused).toMatch(/section o task/);
    expect(run(PLAN(), { action: 'collapse', section: 0, task: 'a' }).refused).toMatch(/uno solo/);
    expect(run(PLAN(), { action: 'collapse', section: 5 }).refused).toMatch(/no existe/);
  });
});

describe('gantt_edit dates', () => {
  it('shifts a task like a drag and reports no change for a zero shift', () => {
    const r = run(PLAN(), { action: 'dates', task: 'c', shift: 3 });
    const doc = changed(r);
    expect(getAt(doc, 'sections.1.tasks.0.start')).toBe('2026-12-24');
    expect(getAt(doc, 'sections.1.tasks.0.duration')).toBe('2d');
    expect(r.selection).toEqual({ kind: 'node', ids: ['sections.1.tasks.0'] });
    expectNoChange(run(PLAN(), { action: 'dates', task: 'c', shift: 0 }));
  });

  it('sets a start date, drops the dependency when moving before predecessors, and keeps it when later', () => {
    const earlier = run(PLAN(), { action: 'dates', task: 'b', start: '2026-12-08' });
    const doc = changed(earlier);
    const task = objectAt(doc, 'sections.0.tasks.1');
    expect(task?.start).toBe('2026-12-08');
    expect(task).not.toHaveProperty('after');

    const later = run(PLAN(), { action: 'dates', task: 'b', start: '2026-12-22' });
    expect(getAt(changed(later), 'sections.0.tasks.1')).toMatchObject({ start: '2026-12-22', after: 'a', lag: '2d' });
  });

  it('snaps dates to the next workday in workdays mode', () => {
    const plan = PLAN({ workdays: true });
    const r = run(plan, { action: 'dates', task: 'c', start: '2026-12-26' });
    expect(getAt(changed(r), 'sections.1.tasks.0.start')).toBe('2026-12-28');
  });

  it('resizes from an end date writing duration and removing end, and combines start and end', () => {
    const resized = run(PLAN(), { action: 'dates', task: 'a', end: '2026-12-10' });
    const doc = changed(resized);
    expect(objectAt(doc, 'sections.0.tasks.0')).toMatchObject({ start: '2026-12-07', duration: '4d' });
    expect(objectAt(doc, 'sections.0.tasks.0')).not.toHaveProperty('end');

    const both = run(PLAN(), { action: 'dates', task: 'a', start: '2026-12-09', end: '2026-12-12' });
    expect(objectAt(changed(both), 'sections.0.tasks.0')).toMatchObject({ start: '2026-12-09', duration: '4d' });
    const explicitEnd = { ...PLAN(), sections: [{ title: 'D', tasks: [{ id: 'a', name: 'A', start: '2026-12-07', end: '2026-12-11' }] }] };
    const resizedExplicit = objectAt(changed(run(explicitEnd, { action: 'dates', task: 'a', end: '2026-12-14' })), 'sections.0.tasks.0');
    expect(resizedExplicit).toMatchObject({ duration: '8d' });
    expect(resizedExplicit).not.toHaveProperty('end');
  });

  it('reports no change for the same end date and refuses invalid combinations and milestone ends', () => {
    expectNoChange(run(PLAN(), { action: 'dates', task: 'a', end: '2026-12-13' }));
    expect(run(PLAN(), { action: 'dates', task: 'a' }).refused).toMatch(/start, end o shift/);
    expect(run(PLAN(), { action: 'dates', task: 'a', shift: 2, start: '2026-12-09' }).refused).toMatch(/no ambos/);
    expect(run(PLAN(), { action: 'dates', task: 'a', start: '2026-13-01' }).refused).toMatch(/no es una fecha válida/);
    expect(run(PLAN(), { action: 'dates', task: 'm', end: '2026-12-20' }).refused).toMatch(/hito/);
  });
});

describe('gantt_edit baseline', () => {
  it('saves the drawn dates of every task and clears the baseline', () => {
    const saved = run(PLAN(), { action: 'baseline', op: 'save' });
    const doc = changed(saved);
    expect(getAt(doc, 'baseline')).toEqual({
      a: { start: '2026-12-07', end: '2026-12-13' },
      b: { start: '2026-12-16', end: '2026-12-18' },
      m: { start: '2026-12-18', end: '2026-12-18' },
      c: { start: '2026-12-21', end: '2026-12-22' },
    });
    expectNoChange(run(doc, { action: 'baseline', op: 'save' }));
    const cleared = changed(run(doc, { action: 'baseline', op: 'clear' }));
    expect('baseline' in cleared).toBe(false);
    expectNoChange(run(PLAN(), { action: 'baseline', op: 'clear' }));
  });

  it('refuses to save when the plan does not resolve', () => {
    const broken: JsonObject = { type: 'gantt', sections: [{ title: 'S', tasks: [{ id: 'x', name: 'X', after: 'nada', duration: '1d' }] }] };
    expect(run(broken, { action: 'baseline', op: 'save' }).refused).toBe('No se pudo guardar la línea base: revisa las fechas del plan.');
  });
});

describe('gantt_edit marker', () => {
  it('adds a marker with defaults or with date, label and color', () => {
    const plain = run(PLAN(), { action: 'marker', op: 'add' });
    const doc = changed(plain);
    expect(getAt(doc, 'markers.1')).toEqual({ date: '2026-12-14', label: 'Fecha límite' });
    expect(plain.selection).toBeUndefined();

    const withoutMarkers = PLAN();
    delete withoutMarkers.markers;
    const custom = run(withoutMarkers, { action: 'marker', op: 'add', date: '2026-12-24', label: 'Cierre', color: 'amber' });
    expect(getAt(changed(custom), 'markers.0')).toEqual({ date: '2026-12-24', label: 'Cierre', color: 'amber' });
    expect(run(PLAN(), { action: 'marker', op: 'add', date: '2026-02-30' }).refused).toMatch(/no es una fecha válida/);
  });

  it('updates date, label and color of a marker, removing color with null', () => {
    const edited = run(PLAN(), { action: 'marker', op: 'update', marker: 0, date: '2026-12-22', label: 'Entrega final', color: 'amber' });
    expect(getAt(changed(edited), 'markers.0')).toEqual({ date: '2026-12-22', label: 'Entrega final', color: 'amber' });
    const noColor = run(changed(edited), { action: 'marker', op: 'update', marker: 'markers.0', color: null });
    expect(getAt(changed(noColor), 'markers.0')).toEqual({ date: '2026-12-22', label: 'Entrega final' });
    expectNoChange(run(PLAN(), { action: 'marker', op: 'update', marker: 0, label: 'Entrega' }));
    expect(run(PLAN(), { action: 'marker', op: 'update', marker: 0 }).refused).toMatch(/date, label o color/);
    expect(run(PLAN(), { action: 'marker', op: 'update', marker: 4, label: 'X' }).refused).toMatch(/no existe/);
  });

  it('moves a marker by days (including onto weekends) or to a date', () => {
    const plan = PLAN({ workdays: true });
    const shifted = run(plan, { action: 'marker', op: 'move', marker: 0, shift: 1 });
    expect(getAt(changed(shifted), 'markers.0.date')).toBe('2026-12-19');
    expect(shifted.selection).toEqual({ kind: 'node', ids: ['markers.0'] });
    const dated = run(plan, { action: 'marker', op: 'move', marker: 'markers.0', date: '2026-12-25' });
    expect(getAt(changed(dated), 'markers.0.date')).toBe('2026-12-25');
    expectNoChange(run(plan, { action: 'marker', op: 'move', marker: 0, date: '2026-12-18' }));
    expect(run(plan, { action: 'marker', op: 'move', marker: 0 }).refused).toMatch(/date o shift/);
    expect(run(plan, { action: 'marker', op: 'move', marker: 0, date: '2026-12-25', shift: 1 }).refused).toMatch(/uno solo/);
    expect(run(plan, { action: 'marker', op: 'move', marker: 0, date: '2026-13-01' }).refused).toMatch(/no es una fecha válida/);
  });

  it('removes a marker and drops the empty markers key', () => {
    const r = run(PLAN(), { action: 'marker', op: 'remove', marker: 'markers.0' });
    const doc = changed(r);
    expect('markers' in doc).toBe(false);
    expect(r.selection).toBeUndefined();
    const two = PLAN({ markers: [{ date: '2026-12-18', label: 'Entrega' }, { date: '2026-12-24', label: 'Cierre' }] });
    expect(getAt(changed(run(two, { action: 'marker', op: 'remove', marker: 0 })), 'markers')).toEqual([{ date: '2026-12-24', label: 'Cierre' }]);
    expect(run(PLAN(), { action: 'marker', op: 'remove', marker: 3 }).refused).toMatch(/no existe/);
    expect(run(PLAN(), { action: 'marker', op: 'remove' }).refused).toMatch(/indica marker/);
  });
});

describe('gantt_edit holiday', () => {
  it('adds holidays sorted and without repeats, removes them and drops the empty key', () => {
    const first = changed(run(PLAN(), { action: 'holiday', op: 'add', day: '2026-12-25' }));
    const second = changed(run(first, { action: 'holiday', op: 'add', day: '2026-12-08' }));
    expect(getAt(second, 'holidays')).toEqual(['2026-12-08', '2026-12-25']);
    expectNoChange(run(second, { action: 'holiday', op: 'add', day: '2026-12-25' }));
    const one = changed(run(second, { action: 'holiday', op: 'remove', day: '2026-12-08' }));
    expect(getAt(one, 'holidays')).toEqual(['2026-12-25']);
    const none = changed(run(one, { action: 'holiday', op: 'remove', day: '2026-12-25' }));
    expect('holidays' in none).toBe(false);
    expectNoChange(run(PLAN(), { action: 'holiday', op: 'remove', day: '2026-12-25' }));
  });

  it('refuses an invalid holiday date', () => {
    expect(run(PLAN(), { action: 'holiday', op: 'add', day: '25-12-2026' }).refused).toMatch(/YYYY-MM-DD/);
    expect(run(PLAN(), { action: 'holiday', op: 'add', day: '2026-02-30' }).refused).toMatch(/no es una fecha válida/);
  });
});

describe('gantt_edit with dates and lengths that a file cannot hold', () => {
  const FAR = (task: JsonObject, extra: JsonObject = {}): JsonObject => ({ type: 'gantt', sections: [{ title: 'S', tasks: [{ id: 'a', name: 'A', ...task }] }], ...extra });
  const A = { start: '2026-12-07', duration: '5d' };
  const dates = (doc: JsonObject, args: JsonObject): CommandResult => run(doc, { action: 'dates', task: 'a', ...args });

  it.each([1e7, -740_000, 1e12, -1e12, 1e17, Number.MAX_VALUE])('refuses a shift of %s days, also with working days', (shift) => {
    for (const extra of [{}, { workdays: true, holidays: ['2026-12-08'] }] as JsonObject[]) {
      expect(dates(FAR(A, extra), { shift }).refused).toContain('0100-01-01 a 9999-12-31');
      expect(run(FAR(A, { ...extra, markers: [{ date: '2026-12-07', label: 'M' }] }), { action: 'marker', op: 'move', marker: 0, shift }).refused).toContain('9999-12-31');
      expect(run({ ...FAR(A, extra), sections: [...objects(FAR(A).sections), { title: 'T', tasks: [{ id: 'b', name: 'B', ...A }] }] }, { action: 'move', task: 'a', section: 1, index: 0, shift }).refused).toBeTruthy();
    }
  });

  it('refuses a new task on a day that has no date', () => {
    for (const day of [1e8, -1e8, Number.MAX_SAFE_INTEGER]) expect(run(FAR(A), { action: 'add_task', section: 0, day }).refused).toContain('9999-12-31');
    expect(run(FAR(A, { workdays: true, holidays: ['9999-12-31'] }), { action: 'add_task', section: 0, start: '9999-12-31' }).refused).toContain('9999-12-31');
  });

  it('refuses a task with an end past the last date, and one that is too long', () => {
    expect(dates(FAR({ start: '2026-12-07', end: '2026-12-20' }), { start: '9999-12-30' }).refused).toContain('9999-12-31');
    expect(dates(FAR(A), { end: '9000-01-01' }).refused).toContain('9999 días');
    expect(objectAt(changed(dates(FAR({ start: '9999-12-01', duration: '5d' }), { end: '9999-12-31' })), 'sections.0.tasks.0')?.duration).toBe('31d');
  });

  it('does not save a baseline with a date that has no text', () => {
    expect(run(FAR({ start: '9999-12-30', duration: '9d' }), { action: 'baseline', op: 'save' }).refused).toBeTruthy();
  });

  it('keeps a date that reads when the link of a task past the last date is removed', () => {
    const doc = FAR({ start: '9999-12-30', duration: '9d' });
    const two = { ...doc, sections: [{ title: 'S', tasks: [...objects(objects(doc.sections)[0]?.tasks), { id: 'b', name: 'B', after: 'a', duration: '1d' }] }] };
    expect(objectAt(changed(run(two, { action: 'link', from: 'a', to: 'b' })), 'sections.0.tasks.1')?.start).toMatch(/^\d{4}-\d\d-\d\d$/);
  });

  it('says it in English too', () => {
    langFrom(() => 'en');
    try {
      expect(dates(FAR(A), { shift: 1e7 }).refused).toContain('that date cannot be saved');
      expect(dates(FAR(A), { end: '9000-01-01' }).refused).toContain('9999 days');
    } finally {
      langFrom(() => 'es');
    }
  });

  it('never says OK for a plan that does not read back and draw', async () => {
    const days = [0, 1, -1, 400, -400, 2_900_000, 2_912_300, 2_912_400, -703_000, -704_000, 1e6, 1e9];
    for (const task of [A, { start: '2026-12-07', end: '2026-12-11' }, { start: '2026-12-07', milestone: true }] as JsonObject[]) {
      for (const workdays of [false, true]) {
        for (const shift of days) {
          const made = dates(FAR(task, { workdays }), { shift });
          if (made.doc) expect((await renderDiagram(readDiagram(made.doc).spec)).svg, `${shift}`).not.toContain('NaN');
        }
      }
    }
  });
});
