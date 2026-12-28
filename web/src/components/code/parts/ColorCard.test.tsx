// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setupDom } from '../../../test/setup-dom';
import { ColorCard, type ColorCardProps } from './ColorCard';

setupDom();

const change = vi.fn<(value: string) => void>();
const card = (props: Partial<ColorCardProps> = {}) => (
  <ColorCard value="#1d5b94" hex="#1d5b94" before="#1d5b94" colors={{ marca: '#c33c00', sombra: '#1d5b9480' }} takesAlpha takesNames onScope={vi.fn()} onChange={change} onBack={vi.fn()} onDone={vi.fn()} {...props} />
);
const dots = (): string[] => screen.getAllByRole('radio').map((dot) => dot.getAttribute('aria-label') ?? '');
const pick = (name: string): void => {
  fireEvent.click(screen.getByRole('radio', { name }));
  act(() => void vi.advanceTimersByTime(200));
};

describe('ColorCard', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    change.mockClear();
  });
  afterEach(() => void vi.useRealTimers());

  it('offers the colours of the file before the palette, by their names', () => {
    render(card());
    expect(dots().slice(0, 3)).toEqual(['marca', 'sombra', 'Verde azulado']);
    pick('marca');
    expect(change).toHaveBeenLastCalledWith('marca');
    pick('Rojo');
    expect(change).toHaveBeenLastCalledWith('red');
  });

  it('without names it writes the hex, and without transparency it offers none', () => {
    render(card({ takesNames: false, takesAlpha: false }));
    expect(dots().slice(0, 2)).toEqual(['marca', 'Verde azulado']);
    expect(screen.queryByRole('slider', { name: 'Opacidad de Color' })).toBeNull();
    pick('marca');
    expect(change).toHaveBeenLastCalledWith('#c33c00');
  });

  it('for all that use a name, it changes the hex of the name', () => {
    const onScope = vi.fn();
    render(card({ value: '#c33c00', hex: '#c33c00', scope: { name: 'marca', uses: 3, isAll: true }, onScope }));
    expect(screen.getByRole('radio', { name: 'Todo «marca» (3 sitios)' }).getAttribute('aria-checked')).toBe('true');
    pick('Rojo');
    expect(change).toHaveBeenLastCalledWith('#b23a48');
    fireEvent.click(screen.getByRole('radio', { name: 'Solo aquí' }));
    expect(onScope).toHaveBeenCalledWith(false);
  });

  it('takes a written hex, and nothing that is not one', () => {
    render(card());
    const box = screen.getByRole<HTMLInputElement>('textbox');
    const write = (text: string): void => {
      fireEvent.focus(box);
      fireEvent.change(box, { target: { value: text } });
      fireEvent.blur(box);
      act(() => void vi.advanceTimersByTime(200));
    };
    write('nada');
    expect(change).not.toHaveBeenCalled();
    write('ABCDEF80');
    expect(change).toHaveBeenLastCalledWith('#abcdef80');
  });

  it('keeps the transparency when the wheel moves', () => {
    render(card({ value: '#ff000080', hex: '#ff000080' }));
    fireEvent.keyDown(screen.getByRole('slider', { name: 'Tono' }), { key: 'ArrowRight' });
    expect(change).toHaveBeenLastCalledWith(expect.stringMatching(/^#ff[0-9a-f]{4}80$/));
  });

  it('saves with a name only where it can', () => {
    const onSave = vi.fn();
    const { rerender } = render(card());
    expect(screen.queryByRole('button', { name: 'Guardar con nombre' })).toBeNull();
    rerender(card({ onSave }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar con nombre' }));
    expect(onSave).toHaveBeenCalledWith('#1d5b94');
  });
});
