// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAssist } from '../../../store/assist';
import { useDoc } from '../../../store/doc';
import { useUi } from '../../../store/ui';
import { useWorkspace } from '../../../store/workspace';
import { liveFile, setupDom } from '../../../test/setup-dom';
import { useAnimationPanel, usePlayer } from '../../canvas/player/store';
import { closeSide, openSidePanel, toggleProperties } from '../side-panels';
import { closeSheet } from './one-sheet';
import { PanelHost } from './PanelHost';

const loaded = vi.hoisted(() => ({ code: 0, animation: 0 }));
vi.mock('../../code/CodePanel', () => {
  loaded.code += 1;
  return { CodePanel: () => <textarea aria-label="el código" /> };
});
vi.mock('../../canvas/player/AnimationPanel', () => {
  loaded.animation += 1;
  return { AnimationPanel: () => <p>los pasos</p> };
});
vi.mock('../../styles/StylesPanel', () => ({ StylesPanel: () => <p>los estilos</p> }));

setupDom();

const DOC = JSON.stringify({ type: 'flow', nodes: [{ id: 'a', label: 'A' }], edges: [] });

const at = (width: number, height = 900): void => useUi.getState().setViewport(width, height);
const card = (id: string): HTMLElement | null => document.querySelector(`[data-panel="${id}"]`);
const closeOf = (name: string): HTMLElement => screen.getByRole('button', { name });

beforeEach(() => {
  at(1440);
  useWorkspace.setState({ files: [liveFile('a.json', 'flow', 'json', 'Uno')], current: 'a.json' });
  useDoc.setState({ file: 'a.json', text: DOC, saved: DOC });
});
afterEach(() => {
  act(closeSide);
  useUi.setState({ picking: false });
});

describe('PanelHost', () => {
  it('muestra solo el dibujo al principio y no descarga el código ni la animación', () => {
    render(<PanelHost />);
    expect(document.querySelector('[data-panel]')).toBeNull();
    expect(loaded).toEqual({ code: 0, animation: 0 });
  });

  it('pone la paleta y después el código a la izquierda, y las propiedades a la derecha', async () => {
    at(1920);
    render(<PanelHost />);
    act(() => {
      useUi.getState().toggleCode();
      toggleProperties();
    });
    expect(await screen.findByRole('textbox', { name: 'el código' })).toBeTruthy();
    expect(card('code')?.style).toMatchObject({ left: '12px', top: '12px', bottom: '12px', width: '460px' });
    expect(card('props')?.style).toMatchObject({ right: '12px', top: '12px', width: '300px' });
    act(() => useUi.getState().togglePalette());
    expect(card('shapes')?.style).toMatchObject({ left: '12px', width: '272px' });
    expect(card('code')?.style.left).toBe('296px');
  });

  it('cada tarjeta tiene un solo título y una sola ✕, que la cierra', async () => {
    const user = userEvent.setup();
    at(1920);
    render(<PanelHost />);
    const cases = [
      ['shapes', 'Paleta', () => useUi.getState().togglePalette()],
      ['code', 'Código', () => useUi.getState().toggleCode()],
      ['props', 'Propiedades', toggleProperties],
      ['comments', 'Comentarios', () => openSidePanel('comments')],
      ['steps', 'Animación', () => openSidePanel('animation')],
      ['styles', 'Biblioteca', () => openSidePanel('styles')],
      ['files', 'Archivos', () => useUi.getState().toggleFilesOpen()],
    ] as const;
    for (const [id, title, open] of cases) {
      act(open);
      const box = await waitFor(() => {
        const shown = card(id);
        if (!shown || shown.querySelector('[aria-busy]')) throw new Error(`${id} is not here yet`);
        return shown;
      });
      expect(within(box).getAllByRole('heading', { name: title, level: 2 }), title).toHaveLength(1);
      expect(within(box).getAllByRole('button', { name: /^Cerrar|✕/ }), title).toHaveLength(1);
      await user.click(closeOf(`Cerrar ${title.toLowerCase()}`));
      expect(card(id), title).toBeNull();
    }
    expect(screen.queryByText('con otra ✕')).toBeNull();
  });

  it('dentro de la tarjeta derecha un panel cambia por otro sin cerrarla', async () => {
    render(<PanelHost />);
    act(() => openSidePanel('comments'));
    const box = card('comments');
    act(() => openSidePanel('styles'));
    expect(card('styles')).toBe(box);
    expect(await screen.findByText('los estilos')).toBeTruthy();
    act(toggleProperties);
    expect(card('props')).toBe(box);
  });

  it('Escape cierra la tarjeta; desde un campo, primero sale del campo', async () => {
    const user = userEvent.setup();
    render(<PanelHost />);
    act(toggleProperties);
    const box = card('props');
    screen.getByLabelText('Título').focus();
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(box);
    expect(useUi.getState().showSide).toBe(true);
    await user.keyboard('{Escape}');
    expect(useUi.getState().showSide).toBe(false);
    expect(card('props')).toBeNull();
  });

  it('Escape cierra antes el menú que está abierto dentro', async () => {
    const user = userEvent.setup();
    render(<PanelHost />);
    act(toggleProperties);
    const menu = (e: KeyboardEvent): void => e.preventDefault();
    document.addEventListener('keydown', menu);
    closeOf('Cerrar propiedades').focus();
    await user.keyboard('{Escape}');
    expect(card('props')).not.toBeNull();
    document.removeEventListener('keydown', menu);
    await user.keyboard('{Escape}');
    expect(card('props')).toBeNull();
  });

  it('al cerrarse con el teclado, el foco vuelve al botón que la abrió', async () => {
    const user = userEvent.setup();
    render(
      <>
        <button type="button" onClick={toggleProperties}>
          abrir
        </button>
        <PanelHost />
      </>,
    );
    const button = screen.getByRole('button', { name: 'abrir' });
    await user.click(button);
    closeOf('Cerrar propiedades').focus();
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(button);
  });

  it('las flechas y el arrastre del borde interior cambian el ancho, con sus límites', async () => {
    Element.prototype.setPointerCapture = vi.fn();
    const user = userEvent.setup();
    at(1920);
    render(<PanelHost />);
    act(() => {
      useUi.getState().toggleCode();
      toggleProperties();
    });
    const code = screen.getByRole('separator', { name: 'Ancho de código' });
    code.focus();
    await user.keyboard('{ArrowRight}');
    expect(useUi.getState().codeWidth).toBe(476);
    await user.keyboard('{Home}');
    expect(code.getAttribute('aria-valuenow')).toBe('280');
    const right = screen.getByRole('separator', { name: 'Ancho de propiedades' });
    right.focus();
    await user.keyboard('{ArrowLeft}');
    expect(useUi.getState().inspectorWidth).toBe(316);
    fireEvent.pointerDown(right, { clientX: 1000, pointerId: 1 });
    fireEvent.pointerMove(right, { clientX: 900, pointerId: 1 });
    expect(useUi.getState().inspectorWidth).toBe(416);
    fireEvent.pointerMove(right, { clientX: 100, pointerId: 1 });
    expect(useUi.getState().inspectorWidth).toBe(520);
    fireEvent.pointerUp(right, { clientX: 100, pointerId: 1 });
    fireEvent.pointerMove(right, { clientX: 1000, pointerId: 1 });
    expect(useUi.getState().inspectorWidth).toBe(520);
  });

  it('sin lugar va sobre el dibujo, sin borde para el ancho, y en la tableta deja ver las herramientas', () => {
    at(820, 1100);
    useUi.setState({ showCode: true, showSide: true });
    render(<PanelHost />);
    expect(card('props')?.getAttribute('role')).toBe('dialog');
    expect(card('props')?.style.bottom).toBe('140px');
    expect(screen.queryByRole('separator', { name: 'Ancho de propiedades' })).toBeNull();
    act(() => useUi.setState({ viewport: 700, showSide: false, showCode: false }));
    act(() => useUi.setState({ showCode: true, drawer: 'code' }));
    expect(card('code')?.style.left).toBe('76px');
  });

  it('los archivos van sobre todo: toman el foco y Escape o el velo los cierran', async () => {
    const user = userEvent.setup();
    const { container } = render(<PanelHost />);
    act(() => useUi.getState().toggleFilesOpen());
    const files = screen.getByRole('dialog', { name: 'Archivos' });
    expect(files.contains(document.activeElement)).toBe(true);
    act(() => files.blur());
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(useUi.getState().filesOpen).toBe(false);
    act(() => useUi.getState().toggleFilesOpen());
    const scrim = container.querySelector('[aria-hidden].inset-0');
    if (scrim) await user.click(scrim);
    expect(useUi.getState().filesOpen).toBe(false);
  });

  it('mientras se pide una pieza del dibujo, lo que está encima se quita sin perderse', () => {
    at(390, 664);
    render(<PanelHost />);
    act(() => openSidePanel('animation'));
    const sheet = card('steps');
    expect(sheet?.closest('[hidden]')).toBeNull();
    act(() => useUi.setState({ picking: true }));
    expect(sheet?.closest('[hidden]')).not.toBeNull();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(useAnimationPanel.getState().open).toBe(true);
    act(() => useUi.setState({ picking: false }));
    expect(card('steps')).toBe(sheet);
    expect(sheet?.closest('[hidden]')).toBeNull();
  });

  it('el toque en el dibujo que la trae de vuelta no aprieta nada en ella', () => {
    at(390, 664);
    render(<PanelHost />);
    act(() => openSidePanel('animation'));
    const close = closeOf('Cerrar animación');
    fireEvent.click(close, { detail: 1 });
    expect(useAnimationPanel.getState().open).toBe(true);
    fireEvent.pointerDown(close);
    fireEvent.click(close, { detail: 1 });
    expect(useAnimationPanel.getState().open).toBe(false);
  });

  it('el clic que el texto de una casilla manda a la casilla es del mismo toque', () => {
    render(<PanelHost />);
    act(() => openSidePanel('animation'));
    const close = closeOf('Cerrar animación');
    fireEvent.pointerDown(screen.getByText('los pasos'));
    fireEvent.click(screen.getByText('los pasos'), { detail: 1 });
    fireEvent.click(close, { detail: 1 });
    expect(useAnimationPanel.getState().open).toBe(false);
  });

  describe('en un teléfono', () => {
    it('no pone nada entre el dedo y el dibujo', () => {
      at(390, 664);
      const { container } = render(<PanelHost />);
      act(toggleProperties);
      expect(container.querySelector('[aria-hidden].inset-0')).toBeNull();
      expect(card('props')?.parentElement?.className).toContain('pointer-events-none');
    });

    it('guarda su alto de una pestaña a otra, y abre de nuevo en la mitad', () => {
      at(390, 664);
      render(<PanelHost />);
      act(() => openSidePanel('comments'));
      act(() => useUi.getState().setSheet('tall'));
      act(() => openSidePanel('styles'));
      expect(card('styles')?.dataset.size).toBe('tall');
      act(closeSide);
      act(() => openSidePanel('styles'));
      expect(card('styles')?.dataset.size).toBe('half');
    });

    it('de lado es una isla a la derecha, sin barra para arrastrar', async () => {
      at(844, 390);
      const user = userEvent.setup();
      render(<PanelHost />);
      act(toggleProperties);
      const sheet = card('props');
      expect(sheet?.parentElement?.style).toMatchObject({ width: '420px', top: '10px' });
      expect(sheet?.style.height).toBe('');
      expect(sheet?.querySelector('[data-handle]')).toBeNull();
      closeOf('Cerrar propiedades').focus();
      await user.keyboard('{Escape}');
      expect(card('props')).toBeNull();
    });

    it('el asistente y los demás paneles se turnan', () => {
      at(390, 664);
      render(<PanelHost />);
      act(() => openSidePanel('comments'));
      act(() => useAssist.getState().setOpen(true));
      expect(card('comments')).toBeNull();
      expect(useUi.getState().assisting).toBe(true);
      act(() => useUi.getState().toggleFilesOpen());
      expect(useAssist.getState().open).toBe(false);
      expect(card('files')).not.toBeNull();
      act(() => useUi.getState().toggleCode());
      expect(card('files')).toBeNull();
      act(closeSheet);
      expect(card('code')).toBeNull();
    });

    it('baja mientras algo se reproduce, y después vuelve', () => {
      at(390, 664);
      render(<PanelHost />);
      act(() => openSidePanel('comments'));
      act(() => usePlayer.getState().play('build'));
      expect(card('comments')?.dataset.size).toBe('peek');
      act(() => usePlayer.getState().close());
      expect(card('comments')?.dataset.size).toBe('half');
      act(() => usePlayer.getState().play('build'));
      act(() => useUi.getState().setSheet('tall'));
      act(() => usePlayer.getState().close());
      expect(card('comments')?.dataset.size).toBe('tall');
    });

    it('el código no baja del medio: lo que se reproduce se ve junto a sus líneas', () => {
      at(390, 664);
      render(<PanelHost />);
      act(() => useUi.getState().toggleCode());
      act(() => useUi.getState().setSheet('tall'));
      act(() => usePlayer.getState().play('build'));
      expect(card('code')?.dataset.size).toBe('half');
      act(() => usePlayer.getState().close());
    });
  });

  it('una tarjeta que está al lado del dibujo no se quita', () => {
    render(<PanelHost />);
    act(() => openSidePanel('animation'));
    act(() => useUi.setState({ picking: true }));
    expect(card('steps')?.hidden).toBe(false);
  });

  it('sigue ahí mientras se achica, sin poder usarse, y si se abre de nuevo queda entera', () => {
    const cancel = vi.fn();
    const leaving: { onfinish?: () => void; cancel: () => void } = { cancel };
    vi.stubGlobal('matchMedia', undefined);
    Object.defineProperty(Element.prototype, 'animate', { configurable: true, value: vi.fn(() => leaving) });
    render(<PanelHost />);
    act(toggleProperties);
    const box = card('props');
    act(closeSide);
    expect(card('props')?.hasAttribute('inert')).toBe(true);
    act(toggleProperties);
    expect(cancel).toHaveBeenCalled();
    expect(card('props')).toBe(box);
    expect(box?.hasAttribute('inert')).toBe(false);
    act(closeSide);
    act(() => leaving.onfinish?.());
    expect(card('props')).toBeNull();
    Reflect.deleteProperty(Element.prototype, 'animate');
  });
});
