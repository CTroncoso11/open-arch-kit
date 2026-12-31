import { describe, expect, it } from 'vitest';
import type { Vocab } from '../../api/schemas';
import { findNode } from 'oak-format/engine/model/ops.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { boxFinder, refNamer, refOption } from './refs';

const EMPTY_VOCAB: Vocab = { tech: [], icons: [], enums: {} };

describe('refNamer / refOption', () => {
  it('names flow, architecture and state elements by their label, title or technology', () => {
    const flow = refNamer({ type: 'flow', nodes: [{ id: 'accion', label: 'Acción' }, { id: 'x' }], edges: [] }, EMPTY_VOCAB);
    expect(flow('accion')).toBe('Acción');
    expect(flow('x')).toBeUndefined();
    const vocab = { ...EMPTY_VOCAB, tech: [{ key: 'gcp.cloudsql', title: 'Cloud SQL', category: 'gcp' }] };
    const arch = refNamer({ type: 'architecture', nodes: [{ id: 'db', tech: 'gcp.cloudsql' }, { id: 'api', title: 'Core API' }], edges: [] }, vocab);
    expect(arch('db')).toBe('Cloud SQL');
    expect(arch('api')).toBe('Core API');
  });

  it('shows the name first and keeps the id as the value', () => {
    expect(refOption('accion', 'Acción')).toEqual({ value: 'accion', label: 'Acción · accion' });
    expect(refOption('x', undefined)).toEqual({ value: 'x', label: 'x' });
    expect(refOption('x', 'x')).toEqual({ value: 'x', label: 'x' });
  });
});

describe('boxFinder', () => {
  const DOCS: readonly JsonObject[] = [
    { type: 'architecture', nodes: [{ id: 'a' }], zones: [{ id: 'z', nodes: [{ id: 'b' }], zones: [{ id: 'y', nodes: [{ id: 'c' }] }] }], edges: [] },
    { type: 'flow', nodes: [{ id: 'a' }, { id: 'b' }], groups: [{ id: 'g', nodes: ['a'] }], lanes: [{ id: 'l', nodes: ['b'] }], edges: [] },
    { type: 'state', states: [{ id: 'a' }, { id: 'c', states: [{ id: 'd' }, { id: 'e', states: [{ id: 'f' }] }] }], transitions: [] },
    { type: 'er', entities: [{ id: 'a' }], relations: [] },
    { type: 'class', classes: [{ id: 'a' }], relations: [] },
    { type: 'sequence', participants: [{ id: 'a' }], steps: [] },
  ];

  it.each(DOCS)('finds the same boxes as findNode: $type', (doc) => {
    const find = boxFinder(doc);
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'l', 'y', 'z', 'a.port', '']) expect(find(id), id).toBe(findNode(doc, id));
  });

  it('knows the diagram as it is after a change', () => {
    const before: JsonObject = { type: 'flow', nodes: [{ id: 'a', label: 'Before' }], edges: [] };
    const after: JsonObject = { ...before, nodes: [{ id: 'a', label: 'After' }] };
    expect([refNamer(before, undefined)('a'), refNamer(after, undefined)('a')]).toEqual(['Before', 'After']);
  });
});
