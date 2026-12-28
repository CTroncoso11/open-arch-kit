// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useUi } from '../../../store/ui';
import { setupDom } from '../../../test/setup-dom';
import { useSidePanel } from '../side-panels';
import { TextInput } from '../../ui/TextInput';
import { TipLayer } from '../../ui/TipLayer';
import { Chip } from '../../ui/Chip';
import { LookPanels } from '../LookPanels';
import { PanelCard } from './PanelCard';
import { Sheet } from './Sheet';

vi.mock('../../styles/StylesPanel', () => ({ StylesPanel: () => <p>los estilos</p> }));

setupDom();

afterEach(() => {
  vi.useRealTimers();
});

const PLACE = { offset: 12, top: 0, bottom: 0, width: 300, side: 'right' } as const;

describe('Escape y el foco', () => {
  it('en una hoja, Escape deja primero el campo y el foco queda en ella', async () => {
    const onClose = vi.fn();
    const onCommit = vi.fn();
    const user = userEvent.setup();
    render(
      <Sheet title="Animación" opener="steps" onClose={onClose}>
        <TextInput aria-label="nombre" mode="blur" value="Compra" onCommit={onCommit} />
      </Sheet>,
    );
    const field = screen.getByRole('textbox', { name: 'nombre' });
    await user.type(field, ' normal{Escape}');
    expect(onClose).not.toHaveBeenCalled();
    expect(onCommit).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole('dialog', { name: 'Animación' }));
    await user.type(field, '!{Enter}');
    expect(onCommit).toHaveBeenCalledWith('Compra!');
    expect(document.activeElement).toBe(screen.getByRole('dialog', { name: 'Animación' }));
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('al cerrarse sin nada con el foco, lo recibe un botón y no la página', () => {
    const tree = (isLeaving: boolean) => (
      <>
        <div data-dock="play">
          <button type="button">Pausar</button>
        </div>
        <PanelCard {...PLACE} title="Animación" opener="steps" isLeaving={isLeaving} onClose={() => undefined}>
          <p>pasos</p>
        </PanelCard>
      </>
    );
    const { rerender } = render(tree(false));
    expect(document.activeElement).toBe(document.body);
    rerender(tree(true));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Pausar' }));
  });
});

describe('el aviso de un botón', () => {
  const reach = (button: HTMLElement): void => {
    const matches = button.matches.bind(button);
    Object.defineProperty(button, 'matches', { configurable: true, value: (selector: string) => selector === ':focus-visible' || matches(selector) });
    act(() => button.focus());
    act(() => void vi.advanceTimersByTime(500));
  };
  const shown = (): Element | null => document.querySelector('[aria-hidden].fixed');

  it('se va con su botón aunque el navegador no diga nada, y solo sale si se llega a él con el teclado', async () => {
    vi.useFakeTimers();
    const { rerender } = render(
      <>
        <TipLayer />
        <button type="button" data-tip="Paneles">
          p
        </button>
      </>,
    );
    fireEvent.keyDown(document.body, { key: 'Escape' });
    reach(screen.getByRole('button'));
    expect(shown()).toBeNull();
    act(() => screen.getByRole('button').blur());
    fireEvent.keyDown(document.body, { key: 'Tab' });
    reach(screen.getByRole('button'));
    expect(shown()?.textContent).toBe('Paneles');
    await act(async () => {
      rerender(<TipLayer />);
    });
    expect(shown()).toBeNull();
  });
});

describe('las pestañas del aspecto', () => {
  it('van en la franja que se ve con la hoja abajo, y tocar una la sube', async () => {
    useUi.setState({ viewport: 390, viewportHeight: 664, showSide: true });
    function Panel() {
      useSidePanel();
      return <LookPanels tab="styles" />;
    }
    render(
      <Sheet title="Biblioteca" opener="styles" onClose={() => undefined}>
        <Panel />
      </Sheet>,
    );
    const tab = screen.getByRole('tab', { name: 'Datos' });
    expect(tab.closest('[data-panel-strip]')).not.toBeNull();
    act(() => useUi.getState().setSheet('peek'));
    await userEvent.click(tab);
    expect(useUi.getState().sheet).toBe('half');
  });
});

describe('Chip', () => {
  it('separa su nombre de lo que tiene', () => {
    render(<Chip held={3}>Datos</Chip>);
    expect(screen.getByRole('button').textContent).toBe('Datos 3');
  });
});
