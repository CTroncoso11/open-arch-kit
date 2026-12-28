// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setupDom } from '../../test/setup-dom';
import { Stepper } from './Stepper';

setupDom();
afterEach(() => vi.useRealTimers());

const seen = vi.fn();
function Held({ start = 600, disabled = false }: { start?: number; disabled?: boolean }) {
  const [value, setValue] = useState(start);
  return (
    <Stepper label="Pausa" less="Menos pausa" more="Más pausa" shown={`${value} ms`} value={value} min={0} max={1000} step={100} disabled={disabled} onChange={(next, isRepeat) => (seen(next, isRepeat), setValue(next))} />
  );
}

describe('Stepper', () => {
  it('sube y baja con sus botones y no pasa de sus extremos', async () => {
    seen.mockClear();
    const user = userEvent.setup();
    render(<Held start={900} />);
    await user.click(screen.getByRole('button', { name: 'Más pausa' }));
    expect(seen).toHaveBeenCalledExactlyOnceWith(1000, false);
    expect(screen.getByRole('button', { name: 'Más pausa' })).toHaveProperty('disabled', true);
    await user.click(screen.getByRole('button', { name: 'Menos pausa' }));
    expect(seen).toHaveBeenLastCalledWith(900, false);
  });

  it('un valor entre dos pasos va al más cercano de ese lado', async () => {
    seen.mockClear();
    render(<Held start={630} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Más pausa' }));
    expect(seen).toHaveBeenLastCalledWith(700, false);
  });

  it('sigue mientras se mantiene apretado y para al soltar', () => {
    seen.mockClear();
    vi.useFakeTimers();
    render(<Held start={0} />);
    const more = screen.getByRole('button', { name: 'Más pausa' });
    fireEvent.pointerDown(more, { button: 0 });
    expect(seen).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(600));
    fireEvent.pointerUp(more);
    fireEvent.click(more, { detail: 1 });
    const { length } = seen.mock.calls;
    expect(length).toBeGreaterThan(2);
    expect(seen.mock.calls[0]).toEqual([100, false]);
    expect(seen.mock.calls[1]).toEqual([200, true]);
    act(() => void vi.advanceTimersByTime(600));
    expect(seen.mock.calls).toHaveLength(length);
  });

  it('un toque corto cambia una vez, al hacer clic', () => {
    seen.mockClear();
    render(<Held start={0} />);
    const more = screen.getByRole('button', { name: 'Más pausa' });
    fireEvent.pointerDown(more, { button: 0 });
    fireEvent.pointerUp(more);
    fireEvent.click(more, { detail: 1 });
    expect(seen).toHaveBeenCalledExactlyOnceWith(100, false);
  });

  it('un dedo que desplaza la hoja no cambia nada', () => {
    seen.mockClear();
    vi.useFakeTimers();
    render(<Held start={0} />);
    const more = screen.getByRole('button', { name: 'Más pausa' });
    fireEvent.pointerDown(more, { button: 0 });
    fireEvent.pointerCancel(more);
    act(() => void vi.advanceTimersByTime(600));
    expect(seen).not.toHaveBeenCalled();
  });

  it.each([
    ['pointerup fuera', () => fireEvent.pointerUp(window)],
    ['pointercancel', () => fireEvent.pointerCancel(window)],
    ['pérdida de la captura', () => fireEvent.lostPointerCapture(screen.getByRole('button', { name: 'Más pausa' }))],
    ['la ventana pierde el foco', () => fireEvent.blur(window)],
  ])('deja de repetir con %s', (_, end) => {
    seen.mockClear();
    vi.useFakeTimers();
    render(<Held start={0} />);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Más pausa' }), { button: 0 });
    act(() => void vi.advanceTimersByTime(400));
    end();
    act(() => void vi.advanceTimersByTime(600));
    expect(seen).toHaveBeenCalledExactlyOnceWith(100, false);
  });

  it('después de una pulsación anulada el primer Enter ya cuenta', async () => {
    seen.mockClear();
    render(<Held start={0} />);
    const more = screen.getByRole('button', { name: 'Más pausa' });
    fireEvent.pointerDown(more, { button: 0 });
    fireEvent.pointerLeave(more);
    more.focus();
    await userEvent.setup().keyboard('{Enter}');
    expect(seen).toHaveBeenCalledExactlyOnceWith(100, false);
  });

  it('con el teclado cambia con las flechas', () => {
    seen.mockClear();
    render(<Held />);
    fireEvent.keyDown(screen.getByRole('spinbutton', { name: 'Pausa' }), { key: 'ArrowDown' });
    expect(seen).toHaveBeenLastCalledWith(500, false);
  });

  it('bloqueado no cambia', () => {
    seen.mockClear();
    render(<Held disabled />);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Más pausa' }), { button: 0 });
    fireEvent.keyDown(screen.getByRole('spinbutton', { name: 'Pausa' }), { key: 'ArrowUp' });
    expect(seen).not.toHaveBeenCalled();
  });
});
