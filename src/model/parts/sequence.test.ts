import { describe, expect, it } from 'vitest';
import { parseOak, toOak } from 'oak-format/engine/dsl/index.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt, listAt, objectAt } from 'oak-format/engine/model/path.js';
import { objects, str } from 'oak-format/engine/model/parts/common.js';
import { partKind, PARTS } from './index.js';
import { addBranch, reorderParticipant, sequence } from './sequence.js';

const doc = (): JsonObject => ({
  type: 'sequence',
  title: 'Pago',
  participants: [
    { id: 'web', label: 'Web' },
    { id: 'api', label: 'API', kind: 'service' },
    { id: 'db', label: 'Base', kind: 'database' },
  ],
  steps: [
    { from: 'web', to: 'api', label: 'pagar' },
    { note: 'ojo', over: ['api', 'db'] },
    { divider: 'Fase 2' },
    {
      block: 'alt',
      label: 'ok',
      steps: [{ from: 'api', to: 'db', label: 'guardar' }],
      else: [{ label: 'error', steps: [{ from: 'api', to: 'web', kind: 'reply' }, { note: 'solo db', over: ['db'] }] }],
    },
  ],
});

const ids = (d: JsonObject): string[] => objects(d.participants).map((p) => str(p.id));

describe('sequence parts', () => {
  it('is registered and knows its roles', () => {
    const d = doc();
    expect(partKind(d)).toBe('sequence');
    expect(PARTS.sequence).toBe(sequence);
    expect(sequence.role(d, '')).toBe('root');
    expect(sequence.role(d, 'participants.1')).toBe('participant');
    expect(sequence.role(d, 'steps.0')).toBe('message');
    expect(sequence.role(d, 'steps.1')).toBe('note');
    expect(sequence.role(d, 'steps.2')).toBe('divider');
    expect(sequence.role(d, 'steps.3')).toBe('block');
    expect(sequence.role(d, 'steps.3.steps.0')).toBe('message');
    expect(sequence.role(d, 'steps.3.else.0')).toBe('branch');
    expect(sequence.role(d, 'steps.3.else.0.steps.1')).toBe('note');
    expect(sequence.role(d, 'steps.9')).toBeUndefined();
    expect(sequence.role(d, 'steps.3.label')).toBeUndefined();
    expect(sequence.name(d, 'steps.0')).toBe('web → api');
    expect(sequence.name(d, 'steps.3')).toBe('alt [ok]');
    expect(sequence.refs(d, 'steps.0', 'from')).toEqual(['web', 'api', 'db']);
    expect(sequence.refs(d, 'steps.0', 'label')).toEqual([]);
  });

  it('adds participants after the selection with fresh ids', () => {
    const r = sequence.add(doc(), 'database', ['participants.0']);
    expect(r?.paths).toEqual(['participants.1']);
    expect(objectAt(r?.doc ?? {}, 'participants.1')).toEqual({ id: 'base-de-datos', label: 'Base de datos', kind: 'database' });
    const plain = sequence.add(doc(), 'participant', []);
    expect(plain?.paths).toEqual(['participants.3']);
    expect(objectAt(plain?.doc ?? {}, 'participants.3')).toEqual({ id: 'participante', label: 'Participante' });
  });

  it('adds messages between the selected participants, or the selected and the next one', () => {
    const two = sequence.add(doc(), 'message', ['participants.2', 'participants.0']);
    expect(two?.paths).toEqual(['steps.4']);
    expect(getAt(two?.doc ?? {}, 'steps.4.from')).toBe('db');
    expect(getAt(two?.doc ?? {}, 'steps.4.to')).toBe('web');
    const one = sequence.add(doc(), 'message', ['participants.1']);
    expect(objectAt(one?.doc ?? {}, 'steps.4')).toMatchObject({ from: 'api', to: 'db' });
    const last = sequence.add(doc(), 'message', ['participants.2']);
    expect(objectAt(last?.doc ?? {}, 'steps.4')).toMatchObject({ from: 'db', to: 'api' });
    const none = sequence.add(doc(), 'message', []);
    expect(objectAt(none?.doc ?? {}, 'steps.4')).toMatchObject({ from: 'web', to: 'api' });
  });

  it('places new steps after the selected step or inside the selected block or branch', () => {
    expect(sequence.add(doc(), 'divider', ['steps.0'])?.paths).toEqual(['steps.1']);
    expect(sequence.add(doc(), 'message', ['steps.3'])?.paths).toEqual(['steps.3.steps.1']);
    expect(sequence.add(doc(), 'message', ['steps.3.else.0'])?.paths).toEqual(['steps.3.else.0.steps.2']);
    expect(sequence.add(doc(), 'divider', ['steps.3.else.0.steps.0'])?.paths).toEqual(['steps.3.else.0.steps.1']);
    const note = sequence.add(doc(), 'note', ['participants.2', 'participants.1']);
    expect(objectAt(note?.doc ?? {}, 'steps.4')).toEqual({ note: 'Nota', over: ['db', 'api'] });
    expect(getAt(sequence.add(doc(), 'note', [])?.doc ?? {}, 'steps.4.over')).toEqual(['web']);
  });

  it('adds blocks with a placeholder message and else branches', () => {
    const r = sequence.add(doc(), 'block-loop', ['steps.1']);
    expect(r?.paths).toEqual(['steps.2']);
    expect(objectAt(r?.doc ?? {}, 'steps.2')).toEqual({ block: 'loop', label: 'por cada elemento', steps: [{ from: 'web', to: 'api', label: 'mensaje' }] });
    expect(sequence.add(doc(), 'block-nada', [])).toBeUndefined();
    const b = addBranch(doc(), 'steps.3');
    expect(b?.paths).toEqual(['steps.3.else.1']);
    expect(objectAt(b?.doc ?? {}, 'steps.3.else.1')).toEqual({ label: 'en otro caso', steps: [] });
    expect(addBranch(doc(), 'steps.0')).toBeUndefined();
  });

  it('removes a participant with the messages that use it and drops it from notes', () => {
    const next = sequence.remove(doc(), ['participants.2']);
    expect(ids(next)).toEqual(['web', 'api']);
    expect(getAt(next, 'steps.1.over')).toEqual(['api']);
    expect(listAt(next, 'steps.3.steps')).toEqual([]);
    expect(listAt(next, 'steps.3.else.0.steps')).toEqual([{ from: 'api', to: 'web', kind: 'reply' }]);
    const all = doc();
    expect(sequence.remove(all, ['participants.0', 'participants.1', 'participants.2'])).toBe(all);
  });

  it('removes steps, whole blocks and branches', () => {
    expect(listAt(sequence.remove(doc(), ['steps.3', 'steps.3.steps.0']), 'steps')).toHaveLength(3);
    expect(listAt(sequence.remove(doc(), ['steps.3.else.0']), 'steps.3.else')).toEqual([]);
    const d = doc();
    expect(sequence.remove(d, ['', 'steps.9'])).toBe(d);
  });

  it('renames a participant id and every reference to it', () => {
    const next = sequence.rename(doc(), 'participants.1', 'id', 'core');
    if (typeof next === 'string') throw new Error(next);
    expect(ids(next)).toEqual(['web', 'core', 'db']);
    expect(getAt(next, 'steps.0.to')).toBe('core');
    expect(getAt(next, 'steps.1.over')).toEqual(['core', 'db']);
    expect(getAt(next, 'steps.3.steps.0.from')).toBe('core');
    expect(getAt(next, 'steps.3.else.0.steps.0.from')).toBe('core');
    expect(sequence.rename(doc(), 'participants.1', 'id', 'db')).toBe('Ya existe «db».');
    expect(sequence.rename(doc(), 'participants.1', 'id', 'con espacio')).toBe('Solo letras, números, _ . -');
  });

  it('duplicates participants with a fresh id and steps after themselves', () => {
    const p = sequence.duplicate(doc(), ['participants.1']);
    expect(p?.paths).toEqual(['participants.2']);
    expect(objectAt(p?.doc ?? {}, 'participants.2')).toEqual({ id: 'api-2', label: 'API (copia)', kind: 'service' });
    const s = sequence.duplicate(doc(), ['steps.3']);
    expect(s?.paths).toEqual(['steps.4']);
    expect(getAt(s?.doc ?? {}, 'steps.4')).toEqual(getAt(doc(), 'steps.3'));
  });

  it('reorders participants', () => {
    const r = reorderParticipant(doc(), 'participants.0', 3);
    expect(r?.paths).toEqual(['participants.2']);
    expect(ids(r?.doc ?? {})).toEqual(['api', 'db', 'web']);
    expect(reorderParticipant(doc(), 'participants.0', 1)).toBeUndefined();
    expect(reorderParticipant(doc(), 'steps.0', 0)).toBeUndefined();
  });

  it('round-trips edits through the .oak codec', () => {
    const added = sequence.add(doc(), 'block-opt', ['steps.0'])?.doc ?? {};
    const renamed = sequence.rename(added, 'participants.0', 'id', 'front');
    if (typeof renamed === 'string') throw new Error(renamed);
    const branched = addBranch(renamed, 'steps.1')?.doc ?? {};
    const text = toOak(branched);
    expect(text).toContain('front');
    expect(parseOak(text).data).toEqual(branched);
  });
});
