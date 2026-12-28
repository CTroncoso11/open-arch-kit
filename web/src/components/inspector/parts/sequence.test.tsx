// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt, objectAt } from 'oak-format/engine/model/path.js';
import { useDoc } from '../../../store/doc';
import { useSelection } from '../../../store/selection';
import { setupDom } from '../../../test/setup-dom';
import { Inspector } from '../Inspector';
import { docNow, openPartDoc } from './test-utils';

setupDom();

afterEach(() => {
  vi.useRealTimers();
});

const SEQ: JsonObject = {
  type: 'sequence',
  title: 'Pago',
  participants: [
    { id: 'web', label: 'Web' },
    { id: 'api', label: 'API', kind: 'service' },
    { id: 'db', label: 'Base', kind: 'database' },
  ],
  steps: [
    { from: 'web', to: 'api', label: 'pagar' },
    { block: 'alt', label: 'ok', steps: [{ from: 'api', to: 'db' }] },
    { note: 'ojo', over: ['api'] },
  ],
};

describe('Inspector · secuencia', () => {
  it('edita el texto y el destino del mensaje seleccionado, cada cambio en un paso de deshacer', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    openPartDoc(SEQ, 'sequence', ['steps.0']);
    render(<Inspector />);
    expect(screen.getByText('Mensaje')).toBeTruthy();
    const input = screen.getByLabelText('Texto');
    await userEvent.clear(input);
    await userEvent.type(input, 'cobrar');
    expect(getAt(docNow(), 'steps.0.label')).toBe('cobrar');
    await userEvent.selectOptions(screen.getByLabelText('Hacia'), 'db');
    expect(getAt(docNow(), 'steps.0.to')).toBe('db');
    useDoc.getState().undo();
    expect(objectAt(docNow(), 'steps.0')).toEqual({ from: 'web', to: 'api', label: 'cobrar' });
    useDoc.getState().undo();
    expect(getAt(docNow(), 'steps.0.label')).toBe('pagar');
  });

  it('renombra un participante y actualiza sus referencias en un solo paso', async () => {
    openPartDoc(SEQ, 'sequence', ['participants.1']);
    render(<Inspector />);
    expect(screen.getByTitle('API')).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText('Tipo'), 'queue');
    expect(getAt(docNow(), 'participants.1.kind')).toBe('queue');
    const id = screen.getByLabelText('ID');
    await userEvent.clear(id);
    await userEvent.type(id, 'core');
    await userEvent.tab();
    expect(getAt(docNow(), 'participants.1.id')).toBe('core');
    expect(getAt(docNow(), 'steps.0.to')).toBe('core');
    expect(getAt(docNow(), 'steps.1.steps.0.from')).toBe('core');
    expect(getAt(docNow(), 'steps.2.over')).toEqual(['core']);
    useDoc.getState().undo();
    expect(getAt(docNow(), 'participants.1.id')).toBe('api');
    expect(getAt(docNow(), 'steps.0.to')).toBe('api');
  });

  it('agrega una rama «else» al bloque alt y la selecciona', async () => {
    openPartDoc(SEQ, 'sequence', ['steps.1']);
    render(<Inspector />);
    await userEvent.click(screen.getByRole('button', { name: 'Agregar rama «else»' }));
    expect(objectAt(docNow(), 'steps.1.else.0')).toEqual({ label: 'en otro caso', steps: [] });
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: ['steps.1.else.0'] });
  });

  it('sin selección muestra los campos del diagrama', () => {
    openPartDoc(SEQ, 'sequence');
    render(<Inspector />);
    expect(screen.getByLabelText('Numerar mensajes')).toBeTruthy();
  });
});
