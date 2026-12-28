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

const WIRE: JsonObject = {
  type: 'wireframe',
  title: 'App',
  screens: [
    {
      title: 'Inicio',
      elements: [
        { kind: 'title', text: 'Hola' },
        { kind: 'row', children: [{ kind: 'card', text: 'Resumen', children: [{ kind: 'button', text: 'Pagar' }] }] },
      ],
    },
    { title: 'Pago', elements: [{ kind: 'text', text: 'Total' }] },
  ],
};

const BUTTON = 'screens.0.elements.1.children.0.children.0';

describe('Inspector · wireframe', () => {
  it('edita el texto y la variante de un control anidado, cada cambio en un paso de deshacer', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    openPartDoc(WIRE, 'wireframe', [BUTTON]);
    render(<Inspector />);
    expect(screen.getByText('Control')).toBeTruthy();
    expect(screen.getByText('Botón · Pagar')).toBeTruthy();
    const input = screen.getByLabelText('Texto');
    await userEvent.clear(input);
    await userEvent.type(input, 'Comprar');
    expect(getAt(docNow(), `${BUTTON}.text`)).toBe('Comprar');
    await userEvent.selectOptions(screen.getByLabelText('Variante'), 'danger');
    expect(getAt(docNow(), `${BUTTON}.variant`)).toBe('danger');
    useDoc.getState().undo();
    expect(getAt(docNow(), `${BUTTON}.variant`)).toBeUndefined();
    expect(getAt(docNow(), `${BUTTON}.text`)).toBe('Comprar');
    useDoc.getState().undo();
    expect(getAt(docNow(), `${BUTTON}.text`)).toBe('Pagar');
  });

  it('cambia el tipo de control y edita los elementos por renglón', async () => {
    openPartDoc(WIRE, 'wireframe', ['screens.1.elements.0']);
    render(<Inspector />);
    await userEvent.selectOptions(screen.getByLabelText('Tipo de control'), 'list');
    expect(getAt(docNow(), 'screens.1.elements.0.kind')).toBe('list');
    await userEvent.type(screen.getByLabelText('Elementos (uno por renglón)'), 'Uno{Enter}Dos');
    await userEvent.tab();
    expect(getAt(docNow(), 'screens.1.elements.0.items')).toEqual(['Uno', 'Dos']);
  });

  it('una pantalla permite heredar el dispositivo y duplicarse', async () => {
    openPartDoc(WIRE, 'wireframe', ['screens.1']);
    render(<Inspector />);
    expect(screen.getByText('Pantalla')).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText('Dispositivo'), 'phone');
    expect(getAt(docNow(), 'screens.1.device')).toBe('phone');
    await userEvent.selectOptions(screen.getByLabelText('Dispositivo'), '');
    expect(getAt(docNow(), 'screens.1.device')).toBeUndefined();
    await userEvent.click(screen.getByRole('button', { name: 'Duplicar' }));
    expect(getAt(docNow(), 'screens.2.title')).toBe('Pago');
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: ['screens.2'] });
  });

  it('elimina un control con sus hijos', async () => {
    openPartDoc(WIRE, 'wireframe', ['screens.0.elements.1']);
    render(<Inspector />);
    await userEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
    expect(getAt(docNow(), 'screens.0.elements.1')).toBeUndefined();
    expect(useSelection.getState().selection.kind).toBe('none');
  });

  it('sin selección muestra los campos del diagrama', () => {
    openPartDoc(WIRE, 'wireframe');
    render(<Inspector />);
    expect(screen.getByText('Wireframe')).toBeTruthy();
    expect(screen.getByLabelText('Dispositivo')).toBeTruthy();
  });
});
