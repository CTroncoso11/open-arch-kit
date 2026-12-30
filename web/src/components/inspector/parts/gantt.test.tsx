// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt, objectAt } from 'oak-format/engine/model/path.js';
import { useDoc } from '../../../store/doc';
import { setupDom } from '../../../test/setup-dom';
import { Inspector } from '../Inspector';
import { docNow, openPartDoc } from './test-utils';

setupDom();

afterEach(() => {
  vi.useRealTimers();
});

const PLAN: JsonObject = {
  type: 'gantt',
  title: 'Plan',
  sections: [
    {
      title: 'Diseño',
      tasks: [
        { id: 'a', name: 'Relevamiento', start: '2026-12-07', duration: '1w' },
        { id: 'b', name: 'Modelo', after: 'a', duration: '3d' },
        { id: 'm', name: 'Aprobado', after: 'b', milestone: true },
      ],
    },
  ],
};

describe('Inspector · gantt', () => {
  it('edita el nombre de la tarea seleccionada en un solo paso de deshacer', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    openPartDoc(PLAN, 'gantt', ['sections.0.tasks.1']);
    render(<Inspector />);
    expect(screen.getByText('Tarea')).toBeTruthy();
    const input = screen.getByLabelText('Nombre');
    await userEvent.clear(input);
    await userEvent.type(input, 'Modelo final');
    expect(getAt(docNow(), 'sections.0.tasks.1.name')).toBe('Modelo final');
    useDoc.getState().undo();
    expect(getAt(docNow(), 'sections.0.tasks.1.name')).toBe('Modelo');
  });

  it('edita las dependencias con los chips de «Después de»', async () => {
    openPartDoc(PLAN, 'gantt', ['sections.0.tasks.2']);
    render(<Inspector />);
    const chips = within(screen.getByRole('group', { name: 'Después de' }));
    expect(chips.queryByRole('button', { name: 'm' })).toBeNull();
    await userEvent.click(chips.getByRole('button', { name: 'a' }));
    expect(getAt(docNow(), 'sections.0.tasks.2.after')).toEqual(['b', 'a']);
    await userEvent.click(chips.getByRole('button', { name: 'b' }));
    expect(getAt(docNow(), 'sections.0.tasks.2.after')).toBe('a');
    await userEvent.click(chips.getByRole('button', { name: 'a' }));
    expect(objectAt(docNow(), 'sections.0.tasks.2')).not.toHaveProperty('after');
  });

  it('escribe la holgura de una tarea y la quita al vaciarla', async () => {
    openPartDoc(PLAN, 'gantt', ['sections.0.tasks.1']);
    render(<Inspector />);
    const lag = screen.getByLabelText('Holgura (2d · 1w)');
    await userEvent.type(lag, '2d');
    expect(getAt(docNow(), 'sections.0.tasks.1.lag')).toBe('2d');
    await userEvent.clear(lag);
    expect(objectAt(docNow(), 'sections.0.tasks.1')).not.toHaveProperty('lag');
  });

  it('pliega una sección y activa la carga por persona', async () => {
    openPartDoc(PLAN, 'gantt', ['sections.0']);
    const { unmount } = render(<Inspector />);
    await userEvent.click(screen.getByLabelText('Plegada'));
    expect(getAt(docNow(), 'sections.0.collapsed')).toBe(true);
    unmount();
    openPartDoc(docNow(), 'gantt');
    render(<Inspector />);
    await userEvent.click(screen.getByLabelText('Carga por persona'));
    expect(getAt(docNow(), 'workload')).toBe(true);
  });

  it('guarda y borra la línea base, un paso de deshacer cada vez', async () => {
    openPartDoc(PLAN, 'gantt');
    render(<Inspector />);
    expect(screen.queryByRole('button', { name: 'Borrar línea base' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Guardar línea base' }));
    expect(getAt(docNow(), 'baseline')).toEqual({
      a: { start: '2026-12-07', end: '2026-12-13' },
      b: { start: '2026-12-14', end: '2026-12-16' },
      m: { start: '2026-12-16', end: '2026-12-16' },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Borrar línea base' }));
    expect('baseline' in docNow()).toBe(false);
    useDoc.getState().undo();
    expect('baseline' in docNow()).toBe(true);
    useDoc.getState().undo();
    expect('baseline' in docNow()).toBe(false);
  });

  it('convierte un hito en tarea con una duración', async () => {
    openPartDoc(PLAN, 'gantt', ['sections.0.tasks.2']);
    render(<Inspector />);
    expect(screen.getByText('Hito')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Convertir en tarea' }));
    expect(getAt(docNow(), 'sections.0.tasks.2.milestone')).toBeUndefined();
    expect(getAt(docNow(), 'sections.0.tasks.2.duration')).toBe('5d');
  });

  it('sin selección muestra los campos del diagrama', () => {
    openPartDoc(PLAN, 'gantt');
    render(<Inspector />);
    expect(screen.getByText('Carta Gantt')).toBeTruthy();
    expect(screen.getByLabelText('Escala')).toBeTruthy();
    expect(screen.getByLabelText('Solo días hábiles')).toBeTruthy();
  });

  it('activa resumen, ruta crítica y texto de barras, y al volver al valor por omisión quita la clave', async () => {
    openPartDoc(PLAN, 'gantt');
    render(<Inspector />);
    await userEvent.click(screen.getByLabelText('Barras resumen por sección'));
    await userEvent.click(screen.getByLabelText('Ruta crítica'));
    await userEvent.selectOptions(screen.getByLabelText('Texto en las barras'), 'owner');
    expect(docNow()).toMatchObject({ summaries: true, critical: true, barText: 'owner' });
    await userEvent.click(screen.getByLabelText('Ruta crítica'));
    await userEvent.selectOptions(screen.getByLabelText('Texto en las barras'), '');
    expect('critical' in docNow()).toBe(false);
    expect('barText' in docNow()).toBe(false);
  });
});

describe('Inspector · gantt · feriados', () => {
  const addHoliday = async (day: string): Promise<void> => {
    fireEvent.change(screen.getByLabelText('Nuevo feriado'), { target: { value: day } });
    await userEvent.click(screen.getByRole('button', { name: 'Agregar' }));
  };

  it('agrega feriados ordenados y sin repetir, y los quita borrando la clave al final', async () => {
    openPartDoc(PLAN, 'gantt');
    render(<Inspector />);
    expect((screen.getByRole('button', { name: 'Agregar' }) as HTMLButtonElement).disabled).toBe(true);
    await addHoliday('2026-12-25');
    await addHoliday('2026-12-08');
    await addHoliday('2026-12-25');
    expect(getAt(docNow(), 'holidays')).toEqual(['2026-12-08', '2026-12-25']);
    expect(within(screen.getByRole('list', { name: 'Feriados' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['2026-12-08', '2026-12-25']);
    await userEvent.click(screen.getByRole('button', { name: 'Quitar feriado 2026-12-08' }));
    expect(getAt(docNow(), 'holidays')).toEqual(['2026-12-25']);
    await userEvent.click(screen.getByRole('button', { name: 'Quitar feriado 2026-12-25' }));
    expect('holidays' in docNow()).toBe(false);
  });
});

describe('Inspector · gantt · hitos de fecha', () => {
  it('agrega, edita y elimina hitos de fecha desde la lista del diagrama', async () => {
    openPartDoc({ ...PLAN, today: '2026-12-09' }, 'gantt');
    render(<Inspector />);
    await userEvent.click(screen.getByRole('button', { name: 'Agregar hito de fecha' }));
    expect(getAt(docNow(), 'markers')).toEqual([{ date: '2026-12-09', label: 'Fecha límite' }]);
    fireEvent.change(screen.getByLabelText('Fecha del hito 1'), { target: { value: '2026-12-18' } });
    const label = screen.getByLabelText('Etiqueta del hito 1');
    await userEvent.clear(label);
    await userEvent.type(label, 'Entrega');
    const row = screen.getByRole('listitem');
    await userEvent.click(within(row).getByRole('radio', { name: 'Ámbar' }));
    expect(getAt(docNow(), 'markers.0')).toEqual({ date: '2026-12-18', label: 'Entrega', color: 'amber' });
    await userEvent.click(within(row).getByRole('radio', { name: 'Rojo' }));
    expect(getAt(docNow(), 'markers.0')).toEqual({ date: '2026-12-18', label: 'Entrega' });
    await userEvent.click(screen.getByRole('button', { name: 'Eliminar hito «Entrega»' }));
    expect('markers' in docNow()).toBe(false);
  });

  it('una fecha incompleta no se escribe y la etiqueta vacía mantiene la clave', async () => {
    openPartDoc({ ...PLAN, markers: [{ date: '2026-12-18', label: 'Entrega' }] }, 'gantt', ['markers.0']);
    render(<Inspector />);
    expect(screen.getByText('Hito de fecha')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Fecha'), { target: { value: '' } });
    await userEvent.clear(screen.getByLabelText('Etiqueta'));
    expect(getAt(docNow(), 'markers.0')).toEqual({ date: '2026-12-18', label: '' });
  });

  it('el hito seleccionado en el lienzo se edita y se elimina desde su inspector', async () => {
    openPartDoc({ ...PLAN, markers: [{ date: '2026-12-18', label: 'Entrega' }, { date: '2026-12-21', label: 'Cierre', color: 'blue' }] }, 'gantt', ['markers.1']);
    render(<Inspector />);
    expect(screen.queryByRole('button', { name: 'Duplicar' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Fecha'), { target: { value: '2026-12-22' } });
    await userEvent.click(within(screen.getByRole('radiogroup', { name: 'Color' })).getByRole('radio', { name: 'Rojo' }));
    expect(getAt(docNow(), 'markers.1')).toEqual({ date: '2026-12-22', label: 'Cierre' });
    await userEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
    expect(getAt(docNow(), 'markers')).toEqual([{ date: '2026-12-18', label: 'Entrega' }]);
  });
});

describe('Inspector · gantt · color y etiqueta', () => {
  it('pone y quita el color de una sección', async () => {
    openPartDoc(PLAN, 'gantt', ['sections.0']);
    render(<Inspector />);
    const swatches = within(screen.getByRole('radiogroup', { name: 'Color' }));
    expect(swatches.getByRole('radio', { name: 'Sin color' }).getAttribute('aria-checked')).toBe('true');
    await userEvent.click(swatches.getByRole('radio', { name: 'Verde' }));
    expect(getAt(docNow(), 'sections.0.color')).toBe('green');
    await userEvent.click(swatches.getByRole('radio', { name: 'Sin color' }));
    expect(objectAt(docNow(), 'sections.0')).not.toHaveProperty('color');
  });

  it('pone y quita el color y la etiqueta de una tarea', async () => {
    openPartDoc(PLAN, 'gantt', ['sections.0.tasks.0']);
    render(<Inspector />);
    await userEvent.click(within(screen.getByRole('radiogroup', { name: 'Color' })).getByRole('radio', { name: 'Azul' }));
    await userEvent.type(screen.getByLabelText('Etiqueta'), 'Equipo A');
    expect(objectAt(docNow(), 'sections.0.tasks.0')).toMatchObject({ color: 'blue', label: 'Equipo A' });
    await userEvent.clear(screen.getByLabelText('Etiqueta'));
    await userEvent.click(within(screen.getByRole('radiogroup', { name: 'Color' })).getByRole('radio', { name: 'Sin color' }));
    const task = objectAt(docNow(), 'sections.0.tasks.0');
    expect(task).not.toHaveProperty('label');
    expect(task).not.toHaveProperty('color');
  });

  it('los hitos también tienen color', async () => {
    openPartDoc(PLAN, 'gantt', ['sections.0.tasks.2']);
    render(<Inspector />);
    await userEvent.click(within(screen.getByRole('radiogroup', { name: 'Color' })).getByRole('radio', { name: 'Ámbar' }));
    expect(getAt(docNow(), 'sections.0.tasks.2.color')).toBe('amber');
  });
});
