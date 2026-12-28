// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useDoc } from '../../store/doc';
import { usePopups } from '../../store/popup';
import { useUi } from '../../store/ui';
import { useWorkspace } from '../../store/workspace';
import { liveFile, setupDom } from '../../test/setup-dom';
import { ActionMenu } from '../ui/ActionMenu';
import { ActionSearch } from './ActionSearch';
import { ActionsProvider, useActions } from './actions/catalog';

setupDom();
afterEach(() => usePopups.getState().show(undefined));

const openFile = (): void => {
  useWorkspace.setState({ files: [liveFile('pedidos.json', 'flow', 'json')], current: 'pedidos.json' });
  useDoc.setState({ file: 'pedidos.json', text: '{"type":"flow","nodes":[],"edges":[]}' });
};

function Opener() {
  return (
    <button type="button" onClick={() => usePopups.getState().show('search')}>
      abrir
    </button>
  );
}

const mount = () => {
  openFile();
  const view = render(
    <ActionsProvider>
      <Opener />
      <ActionSearch />
    </ActionsProvider>,
  );
  return { ...view, user: userEvent.setup() };
};

const open = async () => {
  const view = mount();
  await view.user.click(screen.getByRole('button', { name: 'abrir' }));
  return view;
};

const field = (): HTMLElement => screen.getByRole('combobox', { name: 'Buscar una acción' });
const options = (): string[] => screen.getAllByRole('option').map((o) => o.getAttribute('data-action') ?? '');
const option = (id: string): HTMLElement => {
  const found = screen.getAllByRole('option').find((o) => o.getAttribute('data-action') === id);
  if (!found) throw new Error(`no option ${id}`);
  return found;
};
const activeId = (): string | null => document.getElementById(field().getAttribute('aria-activedescendant') ?? '')?.getAttribute('data-action') ?? null;

describe('ActionSearch', () => {
  it('no dibuja nada mientras está cerrado', () => {
    mount();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('abre con el foco en el campo y, sin texto, muestra los grupos en orden', async () => {
    await open();
    expect(document.activeElement).toBe(field());
    const names = within(screen.getByRole('listbox')).getAllByRole('group').map((g) => g.getAttribute('aria-label'));
    expect(names).toEqual(['Archivo', 'Dibujar', 'Animación', 'Paneles', 'Personas', 'Vista', 'Ajustes']);
    expect(options()).not.toContain('share');
    expect(options()).not.toContain('versions');
  });

  it('las apagadas van al final, con su motivo', async () => {
    await open();
    const all = screen.getAllByRole('option');
    const first = all.findIndex((o) => o.getAttribute('aria-disabled') === 'true');
    expect(all.slice(first).every((o) => o.getAttribute('aria-disabled') === 'true')).toBe(true);
    expect(option('duplicate').textContent).toContain('Elige primero algo del dibujo');
  });

  it('busca por el comienzo de las palabras, en cualquier orden y sin acentos', async () => {
    const { user } = await open();
    await user.type(field(), 'CODIG');
    expect(options()).toEqual(['code']);
    await user.clear(field());
    await user.type(field(), 'vista ajus');
    expect(options()).toEqual(['fit']);
    await user.clear(field());
    await user.type(field(), 'odigo');
    expect(screen.queryAllByRole('option')).toEqual([]);
    expect(screen.getByRole('status').textContent).toBe('Nada se llama «odigo».');
  });

  it('pone primero lo que empieza como se escribió', async () => {
    const { user } = await open();
    await user.type(field(), 'ver');
    expect(options().slice(0, 1)).toEqual(['pageview']);
    await user.clear(field());
    await user.type(field(), 'com');
    expect(options()[0]).toBe('comment');
  });

  it('las flechas recorren las usables y dan la vuelta; Enter ejecuta y cierra', async () => {
    const { user } = await open();
    await user.type(field(), 'ani');
    const first = activeId();
    await user.keyboard('{ArrowUp}');
    const last = activeId();
    await user.keyboard('{ArrowDown}');
    expect(activeId()).toBe(first);
    expect(last).not.toBeNull();
    await user.clear(field());
    await user.type(field(), 'animaciones interfaz');
    expect(activeId()).toBe('motion');
    const setMotion = vi.spyOn(useUi.getState(), 'setMotion');
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(setMotion).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'abrir' }));
  });

  it('elegir con el puntero cierra y ejecuta; una apagada no hace nada', async () => {
    const { user } = await open();
    await user.click(option('duplicate'));
    expect(screen.getByRole('dialog')).toBeTruthy();
    await user.click(screen.getByRole('option', { name: /Atajos de teclado/ }));
    expect(useUi.getState().shortcutsOpen).toBe(true);
    expect(usePopups.getState().open).toBeUndefined();
  });

  it('una acción que abre otra ventana emergente la deja abierta', async () => {
    const { user } = await open();
    await user.type(field(), 'exportar{Enter}');
    expect(usePopups.getState().open).toBe('export');
  });

  it('Escape cierra y devuelve el foco', async () => {
    const { user } = await open();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'abrir' }));
  });

  it('al cerrarse desde fuera (Ctrl K otra vez) también devuelve el foco', async () => {
    await open();
    fireEvent.keyDown(field(), { key: 'Tab' });
    expect(document.activeElement).toBe(field());
    usePopups.getState().toggle('search');
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'abrir' }));
  });

  it('abierto desde un menú, devuelve el foco al botón del menú', async () => {
    openFile();
    function Menu() {
      const { keys } = useActions();
      const isOpen = usePopups((s) => s.open === 'menu');
      return (
        <div>
          <button type="button" aria-haspopup="menu" aria-expanded={isOpen} onClick={() => usePopups.getState().toggle('menu')}>
            menú
          </button>
          {isOpen && <ActionMenu label="Oak" origin="top-left" entries={[{ ...keys, run: () => usePopups.getState().show('search') }]} onClose={() => usePopups.getState().show(undefined)} />}
        </div>
      );
    }
    render(
      <ActionsProvider>
        <Menu />
        <ActionSearch />
      </ActionsProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'menú' }));
    await user.click(screen.getByRole('menuitem', { name: /Atajos/ }));
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'menú' }));
  });
});
