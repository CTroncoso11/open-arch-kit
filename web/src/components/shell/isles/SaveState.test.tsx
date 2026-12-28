// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useDoc } from '../../../store/doc';
import { useWorkspace } from '../../../store/workspace';
import { useMode } from '../../../sync/mode';
import { IDLE_SYNC, useSync } from '../../../sync/status';
import { liveFile, setupDom } from '../../../test/setup-dom';
import { SaveState } from './SaveState';

setupDom();

const word = (): string => screen.getByRole('status').textContent ?? '';
const hidden = (text: string): boolean => screen.getByText(text).closest('.sr-only') !== null;

beforeEach(() => {
  useMode.setState({ mode: 'files' });
  useSync.setState(IDLE_SYNC);
  useWorkspace.setState({ files: [liveFile('a.oak', 'flow', 'oak')], current: 'a.oak', online: true });
});

describe('SaveState en modo archivos', () => {
  it.each([
    ['saved', 'Guardado'],
    ['saving', 'Guardando…'],
  ] as const)('%s dice «%s» y no se puede pulsar', (saveState, text) => {
    useDoc.setState({ saveState });
    render(<SaveState />);
    expect(word()).toBe(text);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('sin guardar se pulsa para guardar', async () => {
    const persist = vi.fn(async () => undefined);
    useDoc.setState({ saveState: 'dirty', persist });
    render(<SaveState />);
    await userEvent.click(screen.getByRole('button', { name: 'Sin guardar' }));
    expect(persist).toHaveBeenCalled();
    expect(screen.getByRole('status').getAttribute('title')).toBe('Guardar ahora (Ctrl+S)');
  });

  it('un error dice su causa', () => {
    useDoc.setState({ saveState: 'error', saveError: 'disco lleno' });
    render(<SaveState />);
    expect(screen.getByRole('button', { name: 'Error al guardar' })).toBeTruthy();
    expect(screen.getByRole('status').getAttribute('title')).toBe('disco lleno');
  });

  it('compacto deja solo el punto, con su nombre para lectores de pantalla', () => {
    useDoc.setState({ saveState: 'saved' });
    render(<SaveState compact />);
    expect(hidden('Guardado')).toBe(true);
  });
});

describe('SaveState en un diagrama compartido', () => {
  beforeEach(() => {
    useMode.setState({ mode: 'local' });
    useDoc.setState({ saveState: 'saved' });
    useSync.setState({ ...IDLE_SYNC, docId: 'd1', status: 'online', synced: true });
  });

  it('guardado y en línea', () => {
    render(<SaveState />);
    expect(word()).toBe('En línea. Guardado');
    expect(screen.getByRole('status').getAttribute('title')).toBe('El servidor tiene todos tus cambios');
  });

  it('dice Conectando…, Sincronizando… y Sin conexión', () => {
    useSync.setState({ status: 'connecting', synced: false });
    render(<SaveState />);
    expect(word()).toBe('Conectando…');
    act(() => useSync.setState({ status: 'online' }));
    expect(word()).toBe('Sincronizando…');
    act(() => useSync.setState({ status: 'offline' }));
    expect(word()).toBe('Sin conexión');
  });

  it('sin conexión muestra las palabras también compacto, y los cambios en cola', () => {
    useSync.setState({ status: 'offline', synced: false });
    render(<SaveState compact />);
    expect(hidden('Sin conexión')).toBe(false);
    act(() => useDoc.setState({ saveState: 'dirty' }));
    expect(word()).toBe('Sin conexión');
    expect(screen.getByRole('status').getAttribute('title')).toContain('se guardan en este navegador');
  });

  it.each([
    ['saving', 'Enviando…'],
    ['dirty', 'Cambios en cola'],
    ['error', 'Error al enviar'],
  ] as const)('%s dice «%s» y no se pulsa', (saveState, text) => {
    useDoc.setState({ saveState });
    render(<SaveState />);
    expect(word()).toBe(`En línea. ${text}`);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
