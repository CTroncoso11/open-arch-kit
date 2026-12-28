// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { useDoc } from '../../../store/doc';
import { useSelection } from '../../../store/selection';
import { setupDom } from '../../../test/setup-dom';
import { Inspector } from '../Inspector';
import { docNow, openPartDoc } from './test-utils';

setupDom();

afterEach(() => {
  vi.useRealTimers();
});

const MAP: JsonObject = {
  type: 'mindmap',
  title: 'Plataforma',
  root: { label: 'Centro', children: [{ label: 'Ingesta', children: [{ label: 'DLQ' }] }, { label: 'Motor' }] },
};

describe('Inspector · mapa mental', () => {
  it('edita el texto de la idea seleccionada en un solo paso de deshacer', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    openPartDoc(MAP, 'mindmap', ['root.children.0']);
    render(<Inspector />);
    expect(screen.getByText('Idea')).toBeTruthy();
    const input = screen.getByLabelText('Texto');
    await userEvent.clear(input);
    await userEvent.type(input, 'Captura');
    expect(getAt(docNow(), 'root.children.0.label')).toBe('Captura');
    useDoc.getState().undo();
    expect(getAt(docNow(), 'root.children.0.label')).toBe('Ingesta');
  });

  it('elimina y duplica la idea seleccionada', async () => {
    openPartDoc(MAP, 'mindmap', ['root.children.0']);
    render(<Inspector />);
    await userEvent.click(screen.getByRole('button', { name: 'Duplicar' }));
    expect(getAt(docNow(), 'root.children.1.label')).toBe('Ingesta');
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: ['root.children.1'] });
    await userEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
    expect(getAt(docNow(), 'root.children.1.label')).toBe('Motor');
    expect(useSelection.getState().selection.kind).toBe('none');
  });

  it('sin selección muestra los campos del diagrama', () => {
    openPartDoc(MAP, 'mindmap');
    render(<Inspector />);
    expect(screen.getByText('Mapa mental')).toBeTruthy();
    expect(screen.getByLabelText('Distribución')).toBeTruthy();
  });
});
