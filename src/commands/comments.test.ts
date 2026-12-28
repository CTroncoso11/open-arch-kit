import { describe, expect, it } from 'vitest';
import { getAt, type JsonObject } from '../model/index.js';
import { runCommand, runCommands } from './run.js';
import type { CommandCtx, CommandResult } from './types.js';

const CTX: CommandCtx = { boxes: { a: { x: 10, y: 20, w: 100, h: 40 } }, now: '2026-12-18T10:00:00.000Z', author: { name: 'Agente · Claude', agent: true } };

const FLOW: JsonObject = { type: 'flow', nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ from: 'a', to: 'b' }] };

const run = (doc: JsonObject, name: string, args: unknown): CommandResult => runCommand(doc, { name, args }, CTX);

function changed(r: CommandResult): JsonObject {
  if (r.refused !== undefined) throw new Error(r.refused);
  if (!r.doc) throw new Error(`sin cambios: ${r.summary}`);
  return r.doc;
}

describe('start_thread', () => {
  it('takes ids like the editor (c, c-2) and writes the author and time of the context', () => {
    const r = runCommands(
      FLOW,
      [
        { name: 'start_thread', args: { text: 'uno', on: 'a' } },
        { name: 'start_thread', args: { text: 'dos', x: 1, y: 2 } },
      ],
      CTX,
    );
    expect(r.touched).toEqual(['c', 'c-2']);
    expect(r.doc?.comments).toEqual([
      { id: 'c', x: 110, y: 20, on: 'a', by: 'Agente · Claude', at: '2026-12-18T10:00:00.000Z', text: 'uno' },
      { id: 'c-2', x: 1, y: 2, by: 'Agente · Claude', at: '2026-12-18T10:00:00.000Z', text: 'dos' },
    ]);
  });

  it('never reuses an id of the diagram and needs on or a point', () => {
    const taken: JsonObject = { ...FLOW, nodes: [{ id: 'c' }] };
    expect(run(taken, 'start_thread', { text: 'x', x: 0, y: 0 }).touched).toEqual(['c-2']);
    expect(run(FLOW, 'start_thread', { text: 'x' }).refused).toMatch(/pasa on/);
    expect(run(FLOW, 'start_thread', { text: 'x', on: 'a->b' }).refused).toMatch(/necesita un elemento con id/);
    expect(run(FLOW, 'start_thread', { text: 'x', on: 'nada' }).refused).toBe('No existe el elemento "nada".');
  });

  it('does not take a prototype name for a box', () => {
    const doc: JsonObject = { ...FLOW, nodes: [{ id: 'a' }, { id: '__proto__' }] };
    const made = changed(run(doc, 'start_thread', { text: 'x', on: '__proto__' }));
    expect(made.comments).toMatchObject([{ on: '__proto__', x: 0, y: 0 }]);
  });
});

describe('reply_comment and resolve_thread', () => {
  const doc: JsonObject = { ...FLOW, comments: [{ id: 'c', x: 0, y: 0, by: 'Ana', at: '2026-12-01T10:00:00Z', text: '¿Por qué?' }] };

  it('replies and resolves in one step', () => {
    const next = changed(run(doc, 'reply_comment', { id: 'c', text: 'Porque sí', resolve: true }));
    expect(getAt(next, 'comments.0')).toMatchObject({ resolved: true, replies: [{ by: 'Agente · Claude', at: '2026-12-18T10:00:00.000Z', text: 'Porque sí' }] });
  });

  it('resolves and reopens with an optional reply', () => {
    const resolved = changed(run(doc, 'resolve_thread', { id: 'c', text: 'Listo' }));
    expect(getAt(resolved, 'comments.0.resolved')).toBe(true);
    expect(getAt(resolved, 'comments.0.replies.0.text')).toBe('Listo');
    expect(getAt(changed(run(resolved, 'resolve_thread', { id: 'c', reopen: true })), 'comments.0.resolved')).toBeUndefined();
    expect(run(doc, 'resolve_thread', { id: 'zz' }).refused).toBe('No existe el comentario "zz". Comentarios: c.');
    expect(run(FLOW, 'reply_comment', { id: 'zz', text: 'x' }).refused).toBe('No existe el comentario "zz". El diagrama no tiene comentarios.');
  });
});
