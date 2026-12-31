// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setupDom } from '../../test/setup-dom';
import { Dialog } from './Dialog';

setupDom();

/** Like a browser: showModal focuses the first focusable element, after React already ran autoFocus. */
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement): void {
    this.setAttribute('open', '');
    this.querySelector<HTMLElement>('button, input, textarea, select, [tabindex]')?.focus();
  };
});

function NewDoc({ marked = false }: { marked?: boolean }) {
  const [open] = useState(true);
  return (
    <Dialog open={open} onClose={() => undefined} labelledBy="t">
      <h2 id="t">Nuevo diagrama</h2>
      <div role="tablist">
        <button type="button" role="tab">
          En blanco
        </button>
        <button type="button" role="tab" data-autofocus={marked ? '' : undefined}>
          Desde plantilla
        </button>
      </div>
      <input aria-label="Título" autoFocus />
    </Dialog>
  );
}

describe('Dialog', () => {
  it('al abrir pone el foco en el campo de texto, no en el primer botón', () => {
    render(<NewDoc />);
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Título', hidden: true }));
  });

  it('data-autofocus elige otro elemento', () => {
    render(<NewDoc marked />);
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Desde plantilla', hidden: true }));
  });

  it('onEscape decide si el diálogo sigue abierto al cancelar', () => {
    const onClose = vi.fn();
    const onEscape = vi.fn<() => boolean>();
    onEscape.mockReturnValueOnce(true).mockReturnValueOnce(false);
    render(
      <Dialog open onClose={onClose} labelledBy="t" onEscape={onEscape}>
        <h2 id="t">Nuevo diagrama</h2>
        <button type="button">Aceptar</button>
      </Dialog>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Nuevo diagrama' });
    if (!(dialog instanceof HTMLDialogElement)) throw new Error('Se esperaba un <dialog>');
    const cancel = (): Event => {
      const event = new Event('cancel', { cancelable: true });
      fireEvent(dialog, event);
      return event;
    };
    expect(cancel().defaultPrevented).toBe(true);
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
    expect(cancel().defaultPrevented).toBe(false);
    expect(onEscape).toHaveBeenCalledTimes(2);
  });

  it('cancelar la ventana de elegir un archivo no cuenta como Escape', () => {
    const onEscape = vi.fn<() => boolean>().mockReturnValue(true);
    render(
      <Dialog open onClose={() => undefined} labelledBy="t" onEscape={onEscape}>
        <h2 id="t">Importar</h2>
        <input type="file" aria-label="Archivo" />
      </Dialog>,
    );
    fireEvent(screen.getByLabelText('Archivo'), new Event('cancel', { bubbles: true }));
    expect(onEscape).not.toHaveBeenCalled();
  });

  it('takes the pointer inside a bar that lets the clicks go through', () => {
    render(
      <div className="pointer-events-none">
        <Dialog open onClose={() => undefined} labelledBy="ttl">
          <h2 id="ttl">Title</h2>
        </Dialog>
      </div>,
    );
    expect(document.querySelector('dialog')?.className).toContain('pointer-events-auto');
  });
});
