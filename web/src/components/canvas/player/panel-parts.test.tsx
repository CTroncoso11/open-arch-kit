// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { setupDom } from '../../../test/setup-dom';
import { backOnEscape, TitleField } from './panel-parts';

setupDom();

const escape = (el: HTMLElement): boolean => fireEvent.keyDown(el, { key: 'Escape' });

describe('backOnEscape', () => {
  const level = (onOuter: () => void) => {
    const close = vi.fn();
    render(
      <div data-panel="x" tabIndex={-1} onKeyDown={(e) => !e.defaultPrevented && onOuter()}>
        <button type="button">puerta</button>
        <div onKeyDown={(e) => backOnEscape(e, screen.getByText('puerta'), close)}>
          <input type="text" aria-label="campo" />
          <button type="button">dentro</button>
        </div>
      </div>,
    );
    return close;
  };

  it('leaves the field first and closes with the next one, and what is outside does not hear them', () => {
    const outer = vi.fn();
    const close = level(outer);
    screen.getByLabelText('campo').focus();
    escape(screen.getByLabelText('campo'));
    expect(close).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByText('puerta'));
    escape(screen.getByText('dentro'));
    expect(close).toHaveBeenCalledOnce();
    expect(outer).not.toHaveBeenCalled();
  });

  it('does nothing when something inside heard it already', () => {
    const close = level(vi.fn());
    const inside = screen.getByText('dentro');
    inside.addEventListener('keydown', (e) => e.preventDefault());
    escape(inside);
    expect(close).not.toHaveBeenCalled();
  });
});

describe('TitleField', () => {
  it('has letters of 16 px with a finger: with less, the iPhone zooms the page', () => {
    render(<TitleField label="Nombre" value="Caso 1" locked={false} onCommit={() => undefined} />);
    expect(screen.getByLabelText('Nombre').className).toContain('pointer-coarse:text-[16px]');
  });
});
