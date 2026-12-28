import { describe, expect, it } from 'vitest';
import type { Vocab } from '../../api/schemas';
import { refNamer, refOption } from './refs';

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
