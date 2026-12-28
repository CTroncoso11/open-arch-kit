// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { setupDom } from '../../test/setup-dom';
import { useDataPanel } from '../data/store';
import { docNow } from '../inspector/parts/test-utils';
import { ARCH, openTab, undoSteps } from './cases-fixture';

setupDom();

const DATA: JsonObject = {
  ...ARCH,
  datasets: {
    dia: {
      title: 'Un día',
      columns: [
        { name: 'id', type: 'number' },
        { name: 'servicio', type: 'text' },
        { name: 'hora', type: 'number' },
        { name: 'latencia', type: 'number' },
        { name: 'errores', type: 'number' },
      ],
      rows: [
        [1, 'api', 9, 40, 1],
        [2, 'Base', 9, 80, 2],
        [3, 'api', 13, 400, 3],
      ],
    },
  },
};

describe('HeatTab', () => {
  it('a table is enough to paint; the rest can be changed', async () => {
    const user = userEvent.setup();
    await openTab(DATA, 'heat');
    await user.selectOptions(screen.getByLabelText('Tabla de datos'), 'Un día');
    expect(docNow().heat).toEqual({ metric: 'latencia', data: 'dia', on: 'servicio', time: 'hora' });
    expect(undoSteps()).toBe(1);
    expect(screen.getByRole('status').textContent).toMatch(/de 3 cajas pintadas\. El dibujo quieto muestra hora 13\./);
    await user.selectOptions(screen.getByLabelText('Qué número se pinta'), 'errores');
    await user.selectOptions(screen.getByLabelText('Columna del momento'), '');
    await user.type(screen.getByLabelText('Número más oscuro'), '500{Enter}');
    expect(docNow().heat).toEqual({ metric: 'errores', data: 'dia', on: 'servicio', max: 500 });
    expect(screen.getByText('2 de 3 cajas pintadas.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Quitar los colores' }));
    expect(docNow()).not.toHaveProperty('heat');
  });

  it('without tables it leads to the data', async () => {
    const user = userEvent.setup();
    await openTab(ARCH, 'heat');
    await user.click(screen.getByRole('button', { name: 'Abrir los datos' }));
    expect(useDataPanel.getState()).toMatchObject({ open: true, kind: 'table' });
  });
});
