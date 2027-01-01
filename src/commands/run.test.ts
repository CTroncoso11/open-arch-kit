import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { langFrom } from 'oak-format/engine/i18n/lang.js';
import type { JsonObject } from '../model/index.js';
import { resolveRef, resolveRefs, selectionOf, targetRef } from './refs.js';
import { COMMAND_NAMES, COMMANDS, commandByName } from './registry.js';
import { runCommand, runCommands } from './run.js';
import type { CommandCtx } from './types.js';

const CTX: CommandCtx = { boxes: {}, now: '2026-12-18T10:00:00.000Z', author: { name: 'Agente', agent: true } };

const ARCH: JsonObject = {
  type: 'architecture',
  nodes: [{ id: 'user', title: 'Usuario' }],
  zones: [{ id: 'gcp', title: 'GCP', nodes: [{ id: 'api', title: 'Core API' }, { id: 'db' }] }],
  edges: [
    { from: 'user', to: 'api' },
    { from: 'api', to: 'db' },
  ],
  shapes: [{ id: 'nota', kind: 'text', x: 0, y: 0 }],
  comments: [{ id: 'api-c', x: 0, y: 0, on: 'api', by: 'Ana', text: 'x' }],
};

describe('registry', () => {
  it('has one command per name with an English description, a zod schema and a scope', () => {
    expect(new Set(COMMAND_NAMES).size).toBe(COMMANDS.length);
    for (const c of COMMANDS) {
      expect(c.title.length).toBeGreaterThan(0);
      expect(c.description).not.toMatch(/[áéíóúñ¿¡]|\b(el|los|las|una|del|con)\b/i);
      expect(c.args).toBeInstanceOf(z.ZodType);
      expect(typeof c.toolShape).toBe('object');
      expect(['diagram', 'file']).toContain(c.scope);
    }
    expect(commandByName('align')?.needs).toEqual({ boxes: true });
    expect(commandByName('resize')?.needs).toEqual({ boxes: true });
  });

  it('keeps the agent tool names and adds the new ones', () => {
    for (const name of ['add_node', 'move', 'resize', 'style', 'delete', 'order', 'start_thread', 'reply_comment', 'resolve_thread', 'align', 'distribute', 'auto_arrange', 'rename', 'duplicate', 'reverse_edge', 'reconnect_edge', 'relation_key', 'page_add', 'page_rename', 'page_move', 'page_delete']) {
      expect(COMMAND_NAMES).toContain(name);
    }
  });
});

describe('refs', () => {
  it('finds nodes by id, connections by from->to and elements by path', () => {
    expect(resolveRef(ARCH, 'api')).toEqual({ kind: 'node', id: 'api' });
    expect(resolveRef(ARCH, 'gcp')).toEqual({ kind: 'zone', id: 'gcp' });
    expect(resolveRef(ARCH, 'api->db')).toEqual({ kind: 'edge', index: 1 });
    expect(resolveRef(ARCH, 'edges.0')).toEqual({ kind: 'edge', index: 0 });
    expect(resolveRef(ARCH, 'zones.0.nodes.1')).toEqual({ kind: 'node', id: 'db' });
    expect(resolveRef(ARCH, 'nota')).toEqual({ kind: 'shape', id: 'nota' });
    expect(resolveRef(ARCH, 'api-c')).toEqual({ kind: 'comment', id: 'api-c', path: 'comments.0' });
    expect(resolveRef(ARCH, '.')).toEqual({ kind: 'part', path: '', id: undefined, container: '' });
    expect(resolveRef(ARCH, 'db->api')).toEqual({ refused: 'No existe la conexión db -> api.' });
    expect(resolveRef(ARCH, 'nada')).toEqual({ refused: 'No existe el elemento "nada".' });
  });

  it('finds notes of states and parts of other diagram types', () => {
    const state: JsonObject = { type: 'state', states: [{ id: 's', note: 'n' }], transitions: [] };
    expect(resolveRef(state, 's__note')).toEqual({ kind: 'note', id: 's__note', owner: 's' });
    const seq: JsonObject = { type: 'sequence', participants: [{ id: 'x' }, { id: 'y' }], steps: [{ from: 'x', to: 'y' }] };
    expect(resolveRef(seq, 'y')).toEqual({ kind: 'part', path: 'participants.1', id: 'y', container: 'participants' });
    expect(resolveRef(seq, 'steps.0')).toEqual({ kind: 'part', path: 'steps.0', id: undefined, container: 'steps' });
  });

  it('names targets and turns them into a canvas selection', () => {
    const targets = resolveRefs(ARCH, ['api', 'db', 'api->db']);
    if ('refused' in targets) throw new Error(targets.refused);
    expect(targets.map((t) => targetRef(ARCH, t))).toEqual(['api', 'db', 'edges.1']);
    expect(selectionOf(targets)).toEqual({ kind: 'node', ids: ['api', 'db'] });
    expect(selectionOf([{ kind: 'zone', id: 'gcp' }])).toEqual({ kind: 'zone', id: 'gcp' });
  });
});

describe('runCommand and runCommands', () => {
  it('refuses unknown commands, bad args and documents that are not diagrams', () => {
    expect(runCommand(ARCH, { name: 'volar', args: {} }, CTX).refused).toBe('No existe el comando "volar".');
    expect(runCommand(ARCH, { name: 'align', args: { ids: [], mode: 'left' } }, CTX).refused).toMatch(/^align: ids:/);
    expect(runCommand({ title: 'X' }, { name: 'align', args: { ids: ['a', 'b'], mode: 'left' } }, CTX).refused).toMatch(/^align: este cambio no aplica a este documento/);
  });

  it('gives a subject to the refusals that are read without the command name', () => {
    const gantt: JsonObject = { type: 'gantt', sections: [] };
    const sequence: JsonObject = { type: 'sequence', participants: [{ id: 'a' }, { id: 'b' }], steps: [] };
    const reasons = () => [
      runCommand(gantt, { name: 'align', args: { ids: ['a', 'b'], mode: 'left' } }, CTX).refused,
      runCommand(sequence, { name: 'connect', args: { from: 'a', to: 'b' } }, CTX).refused,
    ];
    expect(reasons()).toEqual([expect.stringMatching(/^align: este cambio no aplica a diagramas gantt/), expect.stringMatching(/^connect: una conexión no aplica a diagramas sequence/)]);
    langFrom(() => 'en');
    try {
      expect(reasons()).toEqual([expect.stringMatching(/^align: this change does not apply to gantt diagrams/), expect.stringMatching(/^connect: a connection does not apply to sequence diagrams/)]);
    } finally {
      langFrom(() => 'es');
    }
  });

  it('is all or nothing: the first refusal drops the whole batch', () => {
    const r = runCommands(
      ARCH,
      [
        { name: 'style', args: { ids: ['api'], status: 'prop' } },
        { name: 'rename', args: { id: 'api', to: 'db' } },
      ],
      CTX,
    );
    expect(r.doc).toBeUndefined();
    expect(r.refused).toBe('Ya existe «db».');
    expect(r.results).toHaveLength(2);
  });

  it('returns no document when nothing changes', () => {
    const r = runCommands(ARCH, [{ name: 'auto_arrange', args: {} }], CTX);
    expect(r.doc).toBeUndefined();
    expect(r.refused).toBeUndefined();
  });

  it('never mutates the input file', () => {
    const before = JSON.stringify(ARCH);
    runCommands(
      ARCH,
      [
        { name: 'delete', args: { ids: ['gcp'] } },
        { name: 'add_node', args: { label: 'Cola', from: 'user' } },
      ],
      CTX,
    );
    expect(JSON.stringify(ARCH)).toBe(before);
  });
});

describe('a heat map with a dataset of the whole file', () => {
  const page = (id: string, box: string): JsonObject => ({
    id,
    title: id,
    diagram: { type: 'architecture', format: 3, heat: { metric: 'ms', data: 'dia', on: 'servicio' }, nodes: [{ id: box, title: box }], edges: [] },
  });
  const datasets = { dia: { columns: [{ name: 'servicio', type: 'text' }, { name: 'ms', type: 'number' }], rows: [['api', 3]] } };
  const rows = (doc: JsonObject | undefined): unknown => (doc?.datasets as { dia: { rows: unknown } } | undefined)?.dia.rows;

  it('follows a renamed box', () => {
    const file: JsonObject = { type: 'pages', format: 3, datasets, pages: [page('uno', 'api'), page('dos', 'db')] };
    const result = runCommand(file, { name: 'rename', args: { id: 'api', to: 'puerta' }, page: 'uno' }, CTX);
    expect(result.refused).toBeUndefined();
    expect(rows(result.doc)).toEqual([['puerta', 3]]);
  });

  it('stays when another page still paints a box of that name', () => {
    const file: JsonObject = { type: 'pages', format: 3, datasets, pages: [page('uno', 'api'), page('dos', 'api')] };
    const result = runCommand(file, { name: 'rename', args: { id: 'api', to: 'puerta' }, page: 'uno' }, CTX);
    expect(rows(result.doc)).toEqual([['api', 3]]);
  });
});
