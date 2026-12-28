// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sheetHeights, useUi, type SheetSize } from '../../../store/ui';
import { setupDom } from '../../../test/setup-dom';
import { PanelStrip, PanelTitle } from './PanelHeader';
import { Sheet } from './Sheet';
import { snapOf } from './sheet-drag';

setupDom();

const HEIGHTS = sheetHeights(664, 154);
const onClose = vi.fn();
beforeEach(() => {
  onClose.mockClear();
  Element.prototype.setPointerCapture = vi.fn();
  useUi.setState({ viewport: 390, viewportHeight: 664, peek: 154, showSide: true });
});

function show(): HTMLElement {
  render(
    <Sheet title="Comentarios" opener="comments" onClose={onClose}>
      <PanelTitle>Pedido grande</PanelTitle>
      <PanelStrip>los tiempos</PanelStrip>
      <input aria-label="campo" />
    </Sheet>,
  );
  const sheet = screen.getByRole('dialog', { name: 'Comentarios' });
  Object.defineProperty(sheet, 'offsetHeight', { get: () => Number.parseFloat(sheet.style.height) });
  return sheet;
}

const handle = (): HTMLElement => screen.getByRole('button', { name: /^(Agrandar|Achicar) el panel$/ });
const isAt = (sheet: HTMLElement, size: SheetSize): void => {
  expect(sheet.dataset.size).toBe(size);
  expect(sheet.style.height).toBe(`${HEIGHTS[size]}px`);
};
const drag = (el: Element, by: number): void => {
  fireEvent.pointerDown(el, { clientY: 400, pointerId: 1, button: 0 });
  fireEvent.pointerMove(el, { clientY: 400 - by, pointerId: 1 });
};
/** It rests before it leaves, so it does not flick. */
const leave = (el: Element, by: number): void => {
  const up = new PointerEvent('pointercancel', { bubbles: true, pointerId: 1, clientY: 400 - by });
  act(() => void el.dispatchEvent(up));
};

describe('snapOf', () => {
  it.each([
    [330, 0, 'half'],
    [440, 0, 'tall'],
    [230, 0, 'peek'],
    [100, 0, 'peek'],
    [94, 0, 'closed'],
    [340, -1, 'tall'],
    [160, -1, 'half'],
    [325, 1, 'peek'],
    [480, 1, 'half'],
    [140, 1, 'closed'],
  ] as const)('a %i px, a %f px/ms, queda %s', (height, speed, snap) => {
    expect(HEIGHTS).toEqual({ peek: 154, half: 332, tall: 504 });
    expect(snapOf(height, speed, HEIGHTS)).toBe(snap);
  });

  it('con una cabecera baja no se cierra por moverla un poco', () => {
    const low = sheetHeights(664, 76);
    expect(snapOf(80, 0, low)).toBe('peek');
    expect(snapOf(50, 0, low)).toBe('closed');
  });
});

describe('Sheet', () => {
  it('no toma el teclado ni tapa el dibujo; Escape dentro de ella y su ✕ la cierran', async () => {
    const user = userEvent.setup();
    const sheet = show();
    expect(document.activeElement).toBe(document.body);
    expect(sheet.getAttribute('aria-modal')).toBeNull();
    expect(sheet.parentElement?.className).toContain('pointer-events-none');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    await user.type(screen.getByRole('textbox', { name: 'campo' }), 'hola{Escape}');
    expect(onClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(sheet);
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Cerrar comentarios' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('empieza en la mitad; su barra la agranda, la achica y la sube desde lo más bajo', async () => {
    const user = userEvent.setup();
    const sheet = show();
    isAt(sheet, 'half');
    await user.click(handle());
    isAt(sheet, 'tall');
    expect(handle().getAttribute('aria-label')).toBe('Achicar el panel');
    await user.click(handle());
    isAt(sheet, 'half');
    act(() => useUi.getState().setSheet('peek'));
    expect(handle().getAttribute('aria-expanded')).toBe('false');
    handle().focus();
    await user.keyboard('{Enter}');
    isAt(sheet, 'half');
  });

  it('su barra se toca en 44 px y ocupa lo mismo que antes; los botones de la cabecera quedan sobre ella', () => {
    show();
    for (const name of ['h-11', '-mb-[22px]']) expect(handle().classList.contains(name)).toBe(true);
    expect(screen.getByRole('button', { name: 'Cerrar comentarios' }).closest('header')?.className).toContain('[&_:is(button,input,textarea,select,a)]:z-2');
  });

  it('las flechas de la barra van de un alto a otro', async () => {
    const user = userEvent.setup();
    const sheet = show();
    handle().focus();
    await user.keyboard('{ArrowDown}');
    isAt(sheet, 'peek');
    await user.keyboard('{ArrowDown}');
    isAt(sheet, 'peek');
    await user.keyboard('{ArrowUp}{ArrowUp}{ArrowUp}');
    isAt(sheet, 'tall');
  });

  it('en lo más bajo solo se usa la cabecera con su franja, y el foco no se pierde', () => {
    const sheet = show();
    const field = screen.getByRole('textbox', { name: 'campo' });
    const body = field.closest('[data-panel-body]');
    field.focus();
    act(() => useUi.getState().setSheet('peek'));
    expect(body?.hasAttribute('inert')).toBe(true);
    expect(body?.className).toContain('invisible');
    expect(document.activeElement).toBe(sheet);
    expect(screen.getByText('los tiempos').closest('[data-panel-head]')).not.toBeNull();
    act(() => useUi.getState().setSheet('half'));
    expect(body?.hasAttribute('inert')).toBe(false);
  });

  it('se arrastra desde el nombre que pone el panel, y el clic que queda al soltar no la cambia', () => {
    const sheet = show();
    const title = screen.getByText('Pedido grande');
    drag(title, 150);
    expect(sheet.style.height).toBe('482px');
    leave(title, 150);
    isAt(sheet, 'tall');
    fireEvent.click(handle());
    isAt(sheet, 'tall');
    drag(title, -420);
    leave(title, -420);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('mientras se sube desde lo más bajo se ve lo que tiene dentro', () => {
    const sheet = show();
    act(() => useUi.getState().setSheet('peek'));
    const body = sheet.querySelector('[data-panel-body]');
    drag(handle(), 60);
    expect(body?.hasAttribute('inert')).toBe(false);
    leave(handle(), 60);
    isAt(sheet, 'peek');
    expect(body?.hasAttribute('inert')).toBe(true);
  });

  it('la ✕ no arrastra', () => {
    const sheet = show();
    drag(screen.getByRole('button', { name: 'Cerrar comentarios' }), 100);
    isAt(sheet, 'half');
  });

  describe('con el teclado del teléfono', () => {
    const keyboard = (height: number): void => {
      const view = Object.assign(new EventTarget(), { scale: 1, height: window.innerHeight - height, offsetTop: 0 });
      vi.stubGlobal('visualViewport', view);
    };

    it('va sobre él cuando se escribe en ella, para que se vea el campo', () => {
      keyboard(300);
      const sheet = show();
      const place = sheet.parentElement;
      const field = screen.getByRole('textbox', { name: 'campo' });
      const seen = vi.spyOn(field, 'scrollIntoView');
      expect(place?.style.bottom).toContain('80px');
      act(() => field.focus());
      expect(place?.style).toMatchObject({ bottom: '308px', top: '80px' });
      expect(seen).toHaveBeenCalled();
      act(() => field.blur());
      expect(place?.style.bottom).toContain('80px');
    });

    it('mientras se escribe el código deja ver el dibujo, y su cabecera se guarda', () => {
      act(() => useUi.setState({ viewportHeight: 844, keyboard: 336 }));
      const sheet = show();
      expect(sheet.style.height).toBe('270px');
      expect(sheet.querySelector('[data-panel-head]')?.hasAttribute('hidden')).toBe(true);
      act(() => useUi.setState({ keyboard: 0 }));
      expect(sheet.style.height).toBe('422px');
      expect(sheet.querySelector('[data-panel-head]')?.hasAttribute('hidden')).toBe(false);
    });

    it('con poco lugar toma también el de las islas de arriba', () => {
      keyboard(300);
      act(() => useUi.getState().setViewport(375, 553));
      const sheet = show();
      act(() => screen.getByRole('textbox', { name: 'campo' }).focus());
      expect(sheet.parentElement?.style.top).toBe('10px');
    });
  });
});

describe('the head on a short phone', () => {
  it('gives room to the list only where the strip has the kinds of data', () => {
    const sheet = show();
    const header = sheet.querySelector('[data-panel-header]');
    expect(header?.className).toContain('[@media(max-height:700px)]:group-has-[[data-kind-chips]]/head:pb-0');
    expect(header?.closest('[data-panel-head]')?.classList).toContain('group/head');
  });
});
