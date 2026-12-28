// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { setupDom } from '../../test/setup-dom';
import { RefToggles } from './RefToggles';

setupDom();

describe('RefToggles', () => {
  it('respeta el mínimo y el máximo de elecciones', async () => {
    const onChange = vi.fn();
    render(<RefToggles id="r" label="Sobre" options={['a', 'b', 'c']} value={['a', 'b']} min={1} max={2} onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: 'c' }));
    expect(onChange).toHaveBeenLastCalledWith(['b', 'c']);
    await userEvent.click(screen.getByRole('button', { name: 'a' }));
    expect(onChange).toHaveBeenLastCalledWith(['b']);
  });

  it('no deja quitar la última elección cuando hay mínimo', async () => {
    const onChange = vi.fn();
    render(<RefToggles id="r" label="Sobre" options={['a', 'b']} value={['a']} min={1} onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: 'a' }));
    expect(onChange).not.toHaveBeenCalled();
  });
});
