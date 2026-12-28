import { describe, expect, it } from 'vitest';
import { parseDay } from 'oak-format/engine/render/gantt-calendar.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt, objectAt } from 'oak-format/engine/model/path.js';
import { objects, str } from 'oak-format/engine/model/parts/common.js';
import { gantt } from './gantt.js';
import { addTaskAt, clearBaseline, moveTask, progressStep, saveBaseline, setProgress, toggleCollapsed, toggleLink } from './gantt-edits.js';
import type { PartEdit } from 'oak-format/engine/model/parts/types.js';

const plan = (extra: JsonObject = {}): JsonObject => ({
  type: 'gantt',
  title: 'Plan',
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
  ...extra,
});

const ids = (d: JsonObject, s = 0): string[] => objects(objectAt(d, `sections.${s}`)?.tasks).map((t) => str(t.id));

function edit(r: PartEdit | string | undefined): PartEdit {
  if (r === undefined || typeof r === 'string') throw new Error(`sin edición: ${String(r)}`);
  return r;
}

describe('gantt links', () => {
  it('adds a predecessor, turning a single `after` into an array', () => {
    const r = edit(toggleLink(plan(), 'sections.1.tasks.0', 'sections.0.tasks.1'));
    expect(getAt(r.doc, 'sections.0.tasks.1.after')).toEqual(['a', 'c']);
    expect(r.paths).toEqual(['sections.0.tasks.1']);
    const first = edit(toggleLink(plan(), 'sections.0.tasks.0', 'sections.1.tasks.0'));
    expect(getAt(first.doc, 'sections.1.tasks.0.after')).toBe('a');
  });

  it('dropping on a task that already depends on the source removes the link and keeps its drawn date', () => {
    const r = edit(toggleLink(plan(), 'sections.0.tasks.0', 'sections.0.tasks.1'));
    const b = objectAt(r.doc, 'sections.0.tasks.1');
    expect(b).not.toHaveProperty('after');
    expect(b).not.toHaveProperty('lag');
    expect(b?.start).toBe('2026-12-16');
    const two = plan();
    const back = edit(toggleLink(edit(toggleLink(two, 'sections.1.tasks.0', 'sections.0.tasks.1')).doc, 'sections.1.tasks.0', 'sections.0.tasks.1'));
    expect(getAt(back.doc, 'sections.0.tasks.1.after')).toBe('a');
  });

  it('refuses self links and cycles', () => {
    expect(toggleLink(plan(), 'sections.0.tasks.0', 'sections.0.tasks.0')).toBe('Una tarea no puede depender de sí misma.');
    expect(toggleLink(plan(), 'sections.0.tasks.2', 'sections.0.tasks.0')).toMatch(/ciclo/);
    expect(toggleLink(plan(), 'sections.0.tasks.0', 'sections.0')).toMatch(/otra tarea/);
  });
});

describe('gantt move task', () => {
  it('moves a task to another section, before the given index', () => {
    const r = edit(moveTask(plan(), 'sections.0.tasks.0', 1, 0));
    expect(ids(r.doc, 0)).toEqual(['b', 'm']);
    expect(ids(r.doc, 1)).toEqual(['a', 'c']);
    expect(r.paths).toEqual(['sections.1.tasks.0']);
  });

  it('reorders within a section and ignores a move to the same place', () => {
    expect(ids(edit(moveTask(plan(), 'sections.0.tasks.0', 0, 3)).doc)).toEqual(['b', 'm', 'a']);
    expect(moveTask(plan(), 'sections.0.tasks.0', 0, 1)).toBeUndefined();
  });

  it('refuses to leave a section empty', () => {
    expect(moveTask(plan(), 'sections.1.tasks.0', 0, 0)).toBe('Una sección no puede quedar sin tareas.');
  });
});

describe('gantt progress, new task, sections', () => {
  it('sets progress in steps of 5 within 0–100; 0 removes the key; milestones have none', () => {
    expect(progressStep(42)).toBe(40);
    expect(progressStep(143)).toBe(100);
    expect(progressStep(-3)).toBe(0);
    const r = edit(setProgress(plan(), 'sections.0.tasks.0', 63));
    expect(getAt(r.doc, 'sections.0.tasks.0.progress')).toBe(65);
    expect(setProgress(r.doc, 'sections.0.tasks.0', 64)).toBeUndefined();
    expect(objectAt(edit(setProgress(r.doc, 'sections.0.tasks.0', 1)).doc, 'sections.0.tasks.0')).not.toHaveProperty('progress');
    expect(setProgress(plan(), 'sections.0.tasks.2', 50)).toBeUndefined();
  });

  it('creates a 5-day task at the end of a section on the next working day, with a fresh id', () => {
    const r = edit(addTaskAt(plan({ workdays: true }), 1, parseDay('2026-12-26')));
    expect(r.paths).toEqual(['sections.1.tasks.1']);
    expect(objectAt(r.doc, 'sections.1.tasks.1')).toEqual({ id: 'tarea', name: 'Nueva tarea', start: '2026-12-28', duration: '5d' });
    const again = edit(addTaskAt(r.doc, 0, parseDay('2026-12-08')));
    expect(getAt(again.doc, 'sections.0.tasks.3.id')).toBe('tarea-2');
  });

  it('toggles a section collapsed, removing the key when unfolded', () => {
    const r = edit(toggleCollapsed(plan(), 'sections.1'));
    expect(getAt(r.doc, 'sections.1.collapsed')).toBe(true);
    expect(objectAt(edit(toggleCollapsed(r.doc, 'sections.1')).doc, 'sections.1')).not.toHaveProperty('collapsed');
    expect(toggleCollapsed(plan(), 'sections.0.tasks.0')).toBeUndefined();
  });
});

describe('gantt baseline', () => {
  it('saves the drawn dates of every task, milestones on one day, and clears them', () => {
    const doc = saveBaseline(plan());
    expect(doc?.baseline).toEqual({
      a: { start: '2026-12-07', end: '2026-12-13' },
      b: { start: '2026-12-16', end: '2026-12-18' },
      m: { start: '2026-12-18', end: '2026-12-18' },
      c: { start: '2026-12-21', end: '2026-12-22' },
    });
    expect(doc && clearBaseline(doc)).not.toHaveProperty('baseline');
    expect(clearBaseline(plan())).toBeUndefined();
    expect(saveBaseline(plan({ sections: [{ title: 'S', tasks: [{ id: 'x', name: 'X', after: 'nada', duration: '1d' }] }] }))).toBeUndefined();
  });

  it('follows renamed tasks and forgets removed ones', () => {
    const doc = saveBaseline(plan()) ?? plan();
    const renamed = gantt.rename(doc, 'sections.0.tasks.0', 'id', 'inicio');
    if (typeof renamed === 'string') throw new Error(renamed);
    expect(Object.keys(objectAt(renamed, 'baseline') ?? {})).toEqual(['b', 'm', 'c', 'inicio']);
    const removed = gantt.remove(renamed, ['sections.1.tasks.0']);
    expect(objectAt(removed, 'baseline')).not.toHaveProperty('c');
  });
});
