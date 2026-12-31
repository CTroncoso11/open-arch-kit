import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt, listAt, objectAt } from 'oak-format/engine/model/path.js';
import { commandByName, COMMANDS } from './registry.js';
import { resolverOf } from './refs.js';
import { runCommand } from './run.js';
import type { CommandCtx, CommandResult } from './types.js';

const CTX: CommandCtx = { boxes: {}, now: '2026-12-21T10:00:00.000Z', author: { name: 'Agente', agent: true } };

const run = (doc: JsonObject, name: string, args: unknown): CommandResult => runCommand(doc, { name, args }, CTX);

function changed(r: CommandResult): JsonObject {
  if (r.refused !== undefined) throw new Error(r.refused);
  if (!r.doc) throw new Error(`sin cambios: ${r.summary}`);
  return r.doc;
}

const SEQ = (): JsonObject => ({
  type: 'sequence',
  title: 'Pago',
  participants: [{ id: 'web', label: 'Web' }, { id: 'api', label: 'API' }],
  steps: [
    { from: 'web', to: 'api', label: 'pagar' },
    { note: 'ojo', over: ['api'] },
  ],
  comments: [{ id: 'c1', x: 0, y: 0, on: 'web', by: 'Ana', text: 'revisar' }],
});

const MAP = (): JsonObject => ({ type: 'mindmap', title: 'Mapa', root: { label: 'Centro', children: [{ label: 'A' }, { label: 'B' }] } });

const GANTT = (): JsonObject => ({
  type: 'gantt',
  title: 'Plan',
  today: '2026-12-14',
  sections: [
    {
      title: 'Diseño',
      tasks: [
        { id: 'a', name: 'A', start: '2026-12-07', duration: '1w' },
        { id: 'b', name: 'B', after: 'a', duration: '3d' },
      ],
    },
  ],
  comments: [{ id: 'c1', x: 0, y: 0, on: 'a', by: 'Ana', text: 'revisar' }],
});

const GIT = (): JsonObject => ({
  type: 'gitgraph',
  title: 'Releases',
  mainBranch: 'main',
  actions: [
    { do: 'commit', id: 'a', message: 'Base' },
    { do: 'branch', name: 'dev' },
    { do: 'commit', id: 'x', message: 'Equis' },
    { do: 'checkout', name: 'main' },
    { do: 'cherry-pick', id: 'x' },
    { do: 'merge', name: 'dev' },
  ],
  comments: [{ id: 'c1', x: 0, y: 0, on: 'x', by: 'Ana', text: 'revisar' }],
});

describe('part commands registry', () => {
  it('registers the five commands with Spanish titles and part diagram types', () => {
    const titles: Record<string, string> = {
      part_add: 'Agregar parte',
      part_delete: 'Eliminar partes',
      part_duplicate: 'Duplicar partes',
      part_rename: 'Renombrar campo id de una parte',
      part_key: 'Crear hijo o hermano (mapa mental)',
    };
    for (const [name, title] of Object.entries(titles)) {
      const command = commandByName(name);
      expect(command, name).toBeDefined();
      expect(COMMANDS.map((c) => c.name)).toContain(name);
      expect(command?.title).toBe(title);
      expect(command?.scope).toBe('diagram');
      expect(command?.types).toEqual(['sequence', 'mindmap', 'gantt', 'gitgraph', 'chart', 'wireframe', 'sankey', 'topic']);
      expect(command?.description).toMatch(/Un solo paso deshacible/);
    }
  });

  it('refuses every part command on another diagram type', () => {
    const flow: JsonObject = { type: 'flow', nodes: [], edges: [] };
    for (const name of ['part_add', 'part_delete', 'part_duplicate', 'part_rename', 'part_key']) {
      expect(run(flow, name, {}).refused, name).toMatch(new RegExp(`^${name}: este cambio no aplica a diagramas flow`));
    }
  });
});

describe('part_add', () => {
  it('adds to a sequence with and without near, by id or by path', () => {
    const near = run(SEQ(), 'part_add', { item: 'actor', near: ['web'] });
    const doc = changed(near);
    expect(objectAt(doc, 'participants.1')).toEqual({ id: 'actor', label: 'Actor', kind: 'actor' });
    expect(listAt(doc, 'participants')).toMatchObject([{ id: 'web' }, { id: 'actor' }, { id: 'api' }]);
    expect(near.selection).toEqual({ kind: 'node', ids: ['participants.1'] });
    expect(near.touched).toEqual(['participants.1']);

    const noNear = run(SEQ(), 'part_add', { item: 'participant' });
    expect(objectAt(changed(noNear), 'participants.2')).toEqual({ id: 'participante', label: 'Participante' });
    expect(noNear.selection).toEqual({ kind: 'node', ids: ['participants.2'] });

    const byPath = run(SEQ(), 'part_add', { item: 'message', near: ['participants.0', 'participants.1'] });
    expect(objectAt(changed(byPath), 'steps.2')).toMatchObject({ from: 'web', to: 'api' });
  });

  it('adds to a mind map next to a selected idea or under the root', () => {
    const near = run(MAP(), 'part_add', { item: 'node', near: ['root.children.0'] });
    expect(getAt(changed(near), 'root.children.0.children.0.label')).toBe('Nueva idea');
    expect(near.selection).toEqual({ kind: 'node', ids: ['root.children.0.children.0'] });
    const noNear = run(MAP(), 'part_add', { item: 'node' });
    expect(getAt(changed(noNear), 'root.children.2.label')).toBe('Nueva idea');
  });

  it('adds to a gantt after a selected task or at the end of the last section', () => {
    const near = run(GANTT(), 'part_add', { item: 'task', near: ['a'] });
    expect(objectAt(changed(near), 'sections.0.tasks.1')).toEqual({ id: 'tarea', name: 'Nueva tarea', after: 'a', duration: '5d' });
    expect(near.selection).toEqual({ kind: 'node', ids: ['sections.0.tasks.1'] });
    const noNear = run(GANTT(), 'part_add', { item: 'milestone' });
    expect(objectAt(changed(noNear), 'sections.0.tasks.2')).toEqual({ id: 'hito', name: 'Nuevo hito', after: 'b', milestone: true });
    const section = run(GANTT(), 'part_add', { item: 'section', near: ['sections.0.tasks.0'] });
    expect(getAt(changed(section), 'sections.1.title')).toBe('Nueva sección');
  });

  it('adds to a gitgraph after a selected action or at the end', () => {
    const near = run(GIT(), 'part_add', { item: 'commit', near: ['actions.0'] });
    expect(objectAt(changed(near), 'actions.1')).toEqual({ do: 'commit', message: 'Nuevo commit' });
    expect(near.selection).toEqual({ kind: 'node', ids: ['actions.1'] });
    const noNear = run(GIT(), 'part_add', { item: 'commit' });
    expect(objectAt(changed(noNear), 'actions.6')).toEqual({ do: 'commit', message: 'Nuevo commit' });
    const branch = run(GIT(), 'part_add', { item: 'branch', near: ['actions.0'] });
    expect(getAt(changed(branch), 'actions.1.name')).toBe('feature');
  });

  it('refuses an unknown palette key listing the valid ones and an impossible insertion', () => {
    const unknown = run(GANTT(), 'part_add', { item: 'nope' });
    expect(unknown.refused).toMatch(/no es una clave válida para gantt/);
    expect(unknown.refused).toContain('task, milestone, section');
    const empty: JsonObject = { type: 'sequence', participants: [], steps: [] };
    expect(run(empty, 'part_add', { item: 'message' }).refused).toBe('No se pudo agregar «Mensaje» aquí.');
  });
});

describe('part_delete', () => {
  it('deletes sequence parts and their references; refuses to leave it without participants', () => {
    const r = run(SEQ(), 'part_delete', { ids: ['api'] });
    const doc = changed(r);
    expect(listAt(doc, 'participants')).toHaveLength(1);
    expect(listAt(doc, 'steps')).toEqual([]);
    expect(r.selection).toEqual({ kind: 'none' });
    expect(run(SEQ(), 'part_delete', { ids: ['web', 'api'] }).refused).toBe('No se puede eliminar: el diagrama quedaría incompleto o inválido.');
  });

  it('deletes mind map ideas, gantt tasks and git commits; refuses guarded removals', () => {
    const map = changed(run(MAP(), 'part_delete', { ids: ['root.children.0'] }));
    expect(listAt(map, 'root.children')).toHaveLength(1);
    expect(run(MAP(), 'part_delete', { ids: ['root'] }).refused).toBe('No se puede eliminar: el diagrama quedaría incompleto o inválido.');

    const gantt = changed(run(GANTT(), 'part_delete', { ids: ['a'] }));
    expect(objectAt(gantt, 'sections.0.tasks.0')).toMatchObject({ id: 'b' });
    expect(objectAt(gantt, 'sections.0.tasks.0')?.after).toBeUndefined();
    expect(run(GANTT(), 'part_delete', { ids: ['a', 'b'] }).refused).toBe('No se puede eliminar: el diagrama quedaría incompleto o inválido.');

    const git: JsonObject = { type: 'gitgraph', actions: [{ do: 'commit', message: 'A' }, { do: 'commit', message: 'B' }] };
    expect(listAt(changed(run(git, 'part_delete', { ids: ['actions.1'] })), 'actions')).toHaveLength(1);
    const one: JsonObject = { type: 'gitgraph', actions: [{ do: 'commit' }] };
    expect(run(one, 'part_delete', { ids: ['actions.0'] }).refused).toBe('No se puede eliminar: el diagrama quedaría incompleto o inválido.');
  });
});

describe('part_duplicate', () => {
  it('duplicates sequence participants with fresh ids and selects the copy', () => {
    const r = run(SEQ(), 'part_duplicate', { ids: ['web'] });
    const doc = changed(r);
    expect(objectAt(doc, 'participants.1')).toEqual({ id: 'web-2', label: 'Web (copia)' });
    expect(r.selection).toEqual({ kind: 'node', ids: ['participants.1'] });
    expect(r.touched).toEqual(['participants.1']);
  });

  it('duplicates mind map nodes, gantt tasks and git commits', () => {
    const map = run(MAP(), 'part_duplicate', { ids: ['root.children.0'] });
    expect(listAt(changed(map), 'root.children')).toHaveLength(3);
    expect(map.selection).toEqual({ kind: 'node', ids: ['root.children.1'] });

    const gantt = run(GANTT(), 'part_duplicate', { ids: ['a'] });
    expect(objectAt(changed(gantt), 'sections.0.tasks.1')).toMatchObject({ id: 'a-2', name: 'A', start: '2026-12-07' });
    expect(gantt.selection).toEqual({ kind: 'node', ids: ['sections.0.tasks.1'] });

    const git = run(GIT(), 'part_duplicate', { ids: ['x'] });
    expect(getAt(changed(git), 'actions.3.id')).toBe('x-2');
    expect(git.selection).toEqual({ kind: 'node', ids: ['actions.3'] });
  });

  it('refuses to duplicate what cannot be copied', () => {
    expect(run(MAP(), 'part_duplicate', { ids: ['root'] }).refused).toMatch(/No se pudo duplicar/);
  });
});

describe('part_rename', () => {
  it('renames a sequence participant with its references and comments', () => {
    const r = run(SEQ(), 'part_rename', { id: 'web', to: 'front' });
    const doc = changed(r);
    expect(getAt(doc, 'participants.0.id')).toBe('front');
    expect(getAt(doc, 'steps.0.from')).toBe('front');
    expect(getAt(doc, 'comments.0.on')).toBe('front');
    expect(r.selection).toEqual({ kind: 'node', ids: ['participants.0'] });
    expect(run(SEQ(), 'part_rename', { id: 'web', to: 'api' }).refused).toBe('Ya existe «api».');
    expect(run(MAP(), 'part_rename', { id: 'root', key: 'label', to: 'Otro' })).toMatchObject({ touched: [] });
  });

  it('refuses an id already used by another element of the document', () => {
    const sankey: JsonObject = { format: 3, type: 'sankey', nodes: [{ id: '007' }], shapes: [{ id: 'n2', kind: 'note', x: 0, y: 0 }] };
    const r = run(sankey, 'part_rename', { id: '007', to: 'n2' });
    expect(r.refused).toBe('Ya existe «n2».');
    expect(r.doc).toBeUndefined();
  });

  it('renames a gantt task id with its links and comments', () => {
    const r = run(GANTT(), 'part_rename', { id: 'a', to: 'diseno' });
    const doc = changed(r);
    expect(getAt(doc, 'sections.0.tasks.0.id')).toBe('diseno');
    expect(getAt(doc, 'sections.0.tasks.1.after')).toBe('diseno');
    expect(getAt(doc, 'comments.0.on')).toBe('diseno');
    expect(run(GANTT(), 'part_rename', { id: 'a', to: 'b' }).refused).toBe('Ya existe «b».');
  });

  it('renames a gitgraph commit id and branch name with their references and comments', () => {
    const commit = run(GIT(), 'part_rename', { id: 'x', to: 'y' });
    const doc = changed(commit);
    expect(getAt(doc, 'actions.2.id')).toBe('y');
    expect(getAt(doc, 'actions.4.id')).toBe('y');
    expect(getAt(doc, 'comments.0.on')).toBe('y');
    expect(commit.selection).toEqual({ kind: 'node', ids: ['actions.2'] });
    expect(run(GIT(), 'part_rename', { id: 'x', to: 'a' }).refused).toBe('Ya existe «a».');

    const branch = run(GIT(), 'part_rename', { id: 'actions.1', key: 'name', to: 'feature' });
    expect(getAt(changed(branch), 'actions.1.name')).toBe('feature');
    expect(getAt(changed(branch), 'actions.5.name')).toBe('feature');

    const root = run(GIT(), 'part_rename', { id: '.', key: 'mainBranch', to: 'trunk' });
    expect(changed(root).mainBranch).toBe('trunk');
  });
});

describe('part_key', () => {
  it('creates a mind map child with Tab and a sibling with Enter', () => {
    const tab = run(MAP(), 'part_key', { ids: ['root.children.0'], key: 'Tab' });
    expect(getAt(changed(tab), 'root.children.0.children.0.label')).toBe('Nueva idea');
    expect(tab.selection).toEqual({ kind: 'node', ids: ['root.children.0.children.0'] });
    const enter = run(MAP(), 'part_key', { ids: ['root.children.0'], key: 'Enter' });
    expect(changed(enter).root).toMatchObject({ children: [{ label: 'A' }, { label: 'Nueva idea' }, { label: 'B' }] });
    expect(enter.selection).toEqual({ kind: 'node', ids: ['root.children.1'] });
  });

  it('refuses types without a key handler', () => {
    expect(run(SEQ(), 'part_key', { ids: ['participants.0'], key: 'Tab' }).refused).toMatch(/no tiene creación por teclado/);
  });
});

describe('many parts at once', () => {
  it('gives new ids to the copies of a whole plan, one after another', () => {
    const tasks = ['a', 'a-2', 'b', 'c'].map((id) => ({ id, name: id, start: '2026-12-07', duration: '1d' }));
    const doc: JsonObject = { type: 'gantt', shapes: [{ id: 'b-2', kind: 'rect', x: 0, y: 0, w: 10, h: 10 }], sections: [{ title: 'S', tasks }] };
    const made = changed(run(doc, 'part_duplicate', { ids: ['a', 'a-2', 'b', 'sections.0.tasks.3'] }));
    const ids = (listAt(made, 'sections.0.tasks') ?? []).map((_, i) => objectAt(made, `sections.0.tasks.${i}`)?.id);
    expect(ids).toEqual(['a', 'a-4', 'a-2', 'a-3', 'b', 'b-3', 'c', 'c-2']);
  });

  it('reads the document a fixed number of times, however many references there are', () => {
    let reads = 0;
    const steps = Array.from({ length: 400 }, (_, i) => ({ from: 'web', to: 'api', label: `call ${i}` }));
    const doc: JsonObject = { type: 'sequence', participants: [{ id: 'web' }, { id: 'api' }], steps };
    Object.defineProperty(doc, 'title', { enumerable: true, get: () => (reads++, 'T') });
    const resolve = resolverOf(doc);
    for (let i = 0; i < 400; i++) expect(resolve(`steps.${i}`)).toMatchObject({ kind: 'part', path: `steps.${i}` });
    expect(reads).toBe(1);
  });
});
