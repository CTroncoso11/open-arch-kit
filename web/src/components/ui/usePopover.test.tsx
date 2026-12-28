// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { setupDom } from '../../test/setup-dom';
import { announceCanvasPress, usePopover } from './usePopover';

setupDom();

function Menu() {
  const { open, setOpen, root } = usePopover();
  return (
    <div ref={root}>
      <button type="button" onClick={() => setOpen((o) => !o)}>
        Menú
      </button>
      {open && <div role="menu">opciones</div>}
    </div>
  );
}

const seen: boolean[] = [];
const onWindowKey = (e: KeyboardEvent): void => {
  seen.push(e.defaultPrevented);
};

afterEach(() => {
  window.removeEventListener('keydown', onWindowKey);
  seen.length = 0;
});

describe('usePopover', () => {
  it('se cierra cuando se presiona el lienzo (iframe)', () => {
    render(<Menu />);
    fireEvent.click(screen.getByRole('button', { name: 'Menú' }));
    expect(screen.getByRole('menu')).toBeTruthy();
    act(() => announceCanvasPress(window));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('Escape cierra el menú y marca la tecla como usada, así el lienzo no borra la selección', () => {
    window.addEventListener('keydown', onWindowKey);
    render(<Menu />);
    fireEvent.click(screen.getByRole('button', { name: 'Menú' }));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(seen).toEqual([true]);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(seen).toEqual([true, false]);
  });
});
