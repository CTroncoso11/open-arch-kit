// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { createRef, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { Fix, Menu, Problem, Suggestion } from 'oak-format/engine/analysis/types.js';
import { setupDom } from '../../../test/setup-dom';
import { IconScope } from '../../packets/packet-data';
import { fixLabel } from './fix-label';
import { KeyRow } from './KeyRow';
import { MenuTray } from './MenuTray';
import { NumberBar } from './NumberBar';
import { PlayMark } from './PlayMark';
import { ProblemBar } from './ProblemBar';
import { SuggestionPicture } from './SuggestionPicture';
import { optionId, SuggestionPopup } from './SuggestionPopup';

setupDom();

/** True when the press was stopped, so the text keeps the focus. */
const keepsFocus = (el: Element): boolean => !fireEvent.pointerDown(el) && !fireEvent.mouseDown(el);

const ITEMS: Suggestion[] = [
  { label: 'web', insert: 'web', help: 'caja', picture: { kind: 'glyph', name: 'node' } },
  { label: 'db', insert: 'db', help: 'base de datos', picture: { kind: 'icon', name: 'db' } },
  { label: 'red', insert: 'red', help: 'color', picture: { kind: 'color', value: '#ff0000' } },
  { label: 'back', insert: 'back', help: 'curva', picture: { kind: 'ease', name: 'back' } },
];

const menu = (items: Menu['items']): Menu => ({ from: 0, to: 0, prefix: '', items });

const problem = (fixes: Fix[]): Problem => ({ line: 2, col: 1, endCol: 4, path: 'edges.0', message: 'No hay una caja «wbe».', fixes });

describe('suggestions', () => {
  it('lists options with their ids, marks the active one and scrolls to it', () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const pick = vi.fn();
    render(<SuggestionPopup id="list" menu={menu(ITEMS)} active={1} way={0} isDeep={false} listRef={createRef()} onPick={pick} onPoint={vi.fn()} onBack={vi.fn()} />);
    expect(screen.getByRole('listbox', { name: 'Sugerencias' }).id).toBe('list');
    const options = screen.getAllByRole('option');
    expect(options.map((o) => o.id)).toEqual(ITEMS.map((_, i) => optionId('list', i)));
    expect(screen.getByRole('option', { selected: true }).textContent).toBe('dbbase de datos');
    expect(scroll.mock.contexts).toContain(options[1]);
    expect(keepsFocus(options[2]!)).toBe(true);
    fireEvent.click(options[2]!);
    expect(pick).toHaveBeenCalledWith(2);
  });

  it('puts the rows of a phone one under the other, back at the start with new ones', () => {
    const pick = vi.fn();
    const { rerender } = render(<MenuTray menu={menu(ITEMS)} isDeep={false} onPick={pick} onBack={vi.fn()} />);
    const list = screen.getByRole('group', { name: 'Sugerencias' });
    list.scrollTop = 80;
    rerender(<MenuTray menu={menu(ITEMS.slice(1))} isDeep={false} onPick={pick} onBack={vi.fn()} />);
    expect(list.scrollTop).toBe(0);
    const first = screen.getByRole('button', { name: /db/ });
    expect(keepsFocus(first)).toBe(true);
    fireEvent.click(first);
    expect(pick).toHaveBeenCalledWith(0, undefined);
  });

  it('draws icons of the editor, of technologies and of the file', () => {
    const { container, rerender } = render(<SuggestionPicture picture={{ kind: 'icon', name: 'db' }} />);
    expect(container.querySelector('use')?.getAttribute('href')).toBe('#i-db');
    rerender(<SuggestionPicture picture={{ kind: 'icon', name: 'sftp' }} />);
    expect(container.querySelector('use')?.getAttribute('href')).toBe('#i-file');
    rerender(
      <IconScope value={{ level: 'file', icons: { caja: '<svg viewBox="0 0 24 24"><rect width="10" height="10"/></svg>' } }}>
        <SuggestionPicture picture={{ kind: 'icon', name: 'own:caja' }} />
      </IconScope>,
    );
    expect(container.querySelector('svg rect')).not.toBeNull();
    rerender(<SuggestionPicture picture={{ kind: 'color', value: '#ff0000' }} />);
    expect(container.querySelector<HTMLElement>('[data-drop]')?.style.background).toBe('rgb(255, 0, 0)');
  });
});

describe('key row', () => {
  it('inserts each symbol with its caret and keeps the focus', () => {
    const insert = vi.fn();
    const hide = vi.fn();
    render(<KeyRow onInsert={insert} onIndent={vi.fn()} onUndo={vi.fn()} onHide={hide} canUndo={false} />);
    for (const name of ['Flecha', 'Corchetes', 'Comillas', 'Dos puntos']) fireEvent.click(screen.getByRole('button', { name }));
    expect(insert.mock.calls).toEqual([['-> ', 0], ['[]', 1], ['""', 1], [': ', 0]]);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Deshacer' }).disabled).toBe(true);
    expect(screen.getAllByRole('button').filter((b) => !b.hasAttribute('disabled')).every(keepsFocus)).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar el teclado' }));
    expect(hide).toHaveBeenCalled();
  });
});

describe('problem bar', () => {
  it('names every kind of fix', () => {
    const fixes: Fix[] = [
      { kind: 'use', word: 'web', edits: [] },
      { kind: 'create', what: 'node', name: 'pagos', edits: [] },
      { kind: 'close', text: '"', edits: [] },
      { kind: 'close', text: ']', edits: [] },
      { kind: 'add', text: ' format 3', edits: [] },
      { kind: 'remove', edits: [] },
    ];
    expect(fixes.map(fixLabel)).toEqual(['Usar web', 'Crear caja pagos', 'Cerrar comillas', 'Cerrar con ]', 'Añadir format 3', 'Quitar']);
  });

  it('offers the first fix and the way to the next problem', () => {
    const fix: Fix = { kind: 'use', word: 'web', edits: [] };
    const onFix = vi.fn();
    const onNext = vi.fn();
    const { container } = render(<ProblemBar problem={problem([fix])} index={0} count={3} onFix={onFix} onGo={vi.fn()} onNext={onNext} />);
    expect(container.firstElementChild?.getAttribute('aria-live')).toBe('polite');
    fireEvent.click(screen.getByRole('button', { name: 'Usar web' }));
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente problema (1 de 3)' }));
    expect(onFix).toHaveBeenCalledWith(fix);
    expect(onNext).toHaveBeenCalled();
    expect(screen.getAllByRole('button').every(keepsFocus)).toBe(true);
  });

  it('shows the way to a problem that has no fix', () => {
    const onGo = vi.fn();
    render(<ProblemBar problem={problem([])} index={0} count={1} onFix={vi.fn()} onGo={onGo} onNext={vi.fn()} />);
    expect(screen.getAllByRole('button')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Ver' }));
    expect(onGo).toHaveBeenCalled();
  });
});

describe('number bar', () => {
  const bar = (value: number) => {
    const onChange = vi.fn();
    const onEnd = vi.fn();
    // The holder writes each move into the text, so the value comes back changed.
    function Held() {
      const [now, setNow] = useState(value);
      return (
        <NumberBar
          label="Duración"
          text={`${now} s`}
          value={now}
          min={0}
          max={1}
          step={0.1}
          onChange={(next) => {
            onChange(next);
            setNow(next);
          }}
          onEnd={onEnd}
        />
      );
    }
    render(<Held />);
    return { onChange, onEnd, slider: screen.getByRole<HTMLInputElement>('slider', { name: 'Duración' }) };
  };

  it('tells each move, and the end only when it is let go', () => {
    const { onChange, onEnd, slider } = bar(0.5);
    expect(slider.getAttribute('aria-valuetext')).toBe('0.5 s');
    expect(fireEvent.pointerDown(slider)).toBe(true);
    fireEvent.input(slider, { target: { value: '0.8' } });
    expect(onChange).toHaveBeenLastCalledWith(0.8);
    expect(onEnd).not.toHaveBeenCalled();
    fireEvent(slider, new Event('change', { bubbles: true }));
    expect(onEnd).toHaveBeenCalledWith(0.8);
  });

  it('steps without the tail of adding decimals, and ends at once', () => {
    const { onChange, onEnd } = bar(0.2);
    const more = screen.getByRole('button', { name: 'Más' });
    expect(keepsFocus(more)).toBe(true);
    fireEvent.click(more);
    expect(onChange).toHaveBeenCalledWith(0.3);
    expect(onEnd).toHaveBeenCalledWith(0.3);
  });

  it('stops at its end', () => {
    bar(1);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Más' }).disabled).toBe(true);
  });
});

describe('play mark', () => {
  it('says what it plays and whether it does', () => {
    const press = vi.fn();
    render(<PlayMark isPlaying={false} label="Reproducir la línea 3" onPress={press} />);
    const mark = screen.getByRole('button', { name: 'Reproducir la línea 3', pressed: false });
    expect(keepsFocus(mark)).toBe(true);
    fireEvent.click(mark);
    expect(press).toHaveBeenCalled();
  });
});
