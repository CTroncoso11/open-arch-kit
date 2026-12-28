// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useDoc } from '../store/doc';
import { usePopups } from '../store/popup';
import { useUi } from '../store/ui';
import { useMode } from '../sync/mode';
import { setupDom } from '../test/setup-dom';
import { useShortcuts } from './useShortcuts';

setupDom();

function Editor({ workbench = true, dialog = false }: { workbench?: boolean; dialog?: boolean }) {
  useShortcuts();
  return (
    <div data-workbench={workbench || undefined}>
      <input aria-label="campo" />
      <input aria-label="barra" type="range" />
      <div className="cm-editor">
        <div aria-label="código" tabIndex={0} />
      </div>
      {dialog && <dialog open />}
    </div>
  );
}

const search = (): boolean => usePopups.getState().open === 'search';
const ctrlK = (target: Element | Document = document.body, more: KeyboardEventInit = {}): boolean => fireEvent.keyDown(target, { key: 'k', code: 'KeyK', ctrlKey: true, ...more });

describe('useShortcuts', () => {
  it('Ctrl K o Cmd K abre y cierra la búsqueda, también desde un campo', () => {
    usePopups.getState().show(undefined);
    render(<Editor />);
    expect(ctrlK(screen.getByLabelText('campo'))).toBe(false);
    expect(search()).toBe(true);
    ctrlK(document.body, { repeat: true });
    expect(search()).toBe(true);
    fireEvent.keyDown(document, { key: 'k', code: 'KeyK', metaKey: true });
    expect(search()).toBe(false);
  });

  it('Ctrl K llega antes que el editor de código, que no la recibe', () => {
    usePopups.getState().show(undefined);
    render(<Editor />);
    const code = screen.getByLabelText('código');
    const heard = vi.fn();
    code.addEventListener('keydown', heard);
    ctrlK(code);
    expect(search()).toBe(true);
    expect(heard).not.toHaveBeenCalled();
  });

  it('no hace nada con un diálogo abierto, sin mesa de trabajo o con otra combinación', () => {
    usePopups.getState().show(undefined);
    const { rerender } = render(<Editor dialog />);
    expect(ctrlK()).toBe(true);
    rerender(<Editor workbench={false} />);
    ctrlK();
    rerender(<Editor />);
    ctrlK(document.body, { shiftKey: true });
    ctrlK(document.body, { altKey: true });
    expect(search()).toBe(false);
  });

  it('guarda, muestra los archivos y los paneles; deshacer no sale de un campo', () => {
    const persist = vi.fn(async () => undefined);
    const undo = vi.fn();
    const redo = vi.fn();
    const toggleCode = vi.fn();
    useDoc.setState({ persist, undo, redo });
    useUi.setState({ toggleCode });
    render(<Editor />);
    const field = screen.getByLabelText('campo');
    fireEvent.keyDown(field, { key: 's', ctrlKey: true });
    fireEvent.keyDown(field, { key: 'o', ctrlKey: true });
    fireEvent.keyDown(field, { key: 'c', code: 'KeyC', altKey: true });
    fireEvent.keyDown(field, { key: 'z', ctrlKey: true });
    expect(persist).toHaveBeenCalledOnce();
    expect(useUi.getState().filesOpen).toBe(true);
    expect(toggleCode).toHaveBeenCalledOnce();
    expect(undo).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true, shiftKey: true });
    fireEvent.keyDown(document.body, { key: 'y', ctrlKey: true });
    expect(undo).toHaveBeenCalledOnce();
    expect(redo).toHaveBeenCalledTimes(2);
  });

  it('deshacer y rehacer funcionan desde una barra, que no tiene letras', () => {
    const undo = vi.fn();
    const redo = vi.fn();
    useDoc.setState({ undo, redo });
    render(<Editor />);
    const bar = screen.getByLabelText('barra');
    fireEvent.keyDown(bar, { key: 'z', ctrlKey: true });
    fireEvent.keyDown(bar, { key: 'y', ctrlKey: true });
    expect(undo).toHaveBeenCalledOnce();
    expect(redo).toHaveBeenCalledOnce();
    expect(fireEvent.keyDown(bar, { key: 'ArrowDown' })).toBe(true);
  });

  it('on the community and legal pages, the diagram that stays open behind does not hear the keys', () => {
    const undo = vi.fn();
    const mode = useMode.getState();
    useDoc.setState({ undo });
    useMode.setState({ mode: 'cloud' });
    location.hash = '#/p';
    render(<Editor />);
    expect(fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true })).toBe(true);
    expect(fireEvent.keyDown(document.body, { key: 'ArrowDown' })).toBe(true);
    expect(undo).not.toHaveBeenCalled();
    location.hash = '#/d/uno';
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    expect(undo).toHaveBeenCalledOnce();
    location.hash = '';
    useMode.setState(mode);
  });
});
