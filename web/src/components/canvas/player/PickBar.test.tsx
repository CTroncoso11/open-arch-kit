// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { useSelection } from '../../../store/selection';
import { useUi } from '../../../store/ui';
import { setupDom } from '../../../test/setup-dom';
import { stage } from '../canvas-fixture';
import { PickBar } from './PickBar';
import { pieceOptions, type PickWant } from './targets';
import { useTimeline, type PiecePick } from './timeline-store';

vi.mock('./targets', { spy: true });
setupDom();

function ask(want: PickWant, start?: PiecePick['start']): ReturnType<typeof vi.fn<PiecePick['onDone']>> {
  stage();
  const onDone = vi.fn<PiecePick['onDone']>();
  render(<PickBar />);
  act(() => useTimeline.getState().ask({ want, onDone, ...(start ? { start } : {}) }));
  return onDone;
}
const press = (id: string): void => act(() => useSelection.getState().select({ kind: 'node', ids: [id] }));

describe('elegir en el lienzo', () => {
  it('reads the list of pieces once while the picks go on', () => {
    ask('many');
    vi.mocked(pieceOptions).mockClear();
    for (const id of ['a', 'b', 'c']) press(id);
    expect(pieceOptions).not.toHaveBeenCalled();
  });

  it('uno termina al primero, sea un elemento o una conexión', () => {
    const onDone = ask('one');
    act(() => useSelection.getState().select({ kind: 'edge', index: 1 }));
    expect(onDone).toHaveBeenCalledExactlyOnceWith([{ from: 'b', to: 'c' }]);
    expect(useTimeline.getState().pick).toBeUndefined();
    expect(useSelection.getState().selection).toEqual({ kind: 'none' });
  });

  it('lo que estaba seleccionado antes no responde por la persona', () => {
    stage();
    const onDone = vi.fn<PiecePick['onDone']>();
    render(<PickBar />);
    useUi.setState({ toast: undefined });
    for (const want of ['one', 'way'] as const) {
      act(() => useSelection.getState().select({ kind: 'node', ids: ['a'] }));
      act(() => useTimeline.getState().ask({ want, onDone, ...(want === 'way' ? { start: ['a'] } : {}) }));
      expect(screen.getByRole('region', { name: 'Elegir en el lienzo' })).toBeTruthy();
      act(() => useTimeline.getState().ask(undefined));
    }
    expect(onDone).not.toHaveBeenCalled();
    expect(useUi.getState().toast).toBeUndefined();
  });

  it('varios: tocar otra vez lo quita, y parte de los que ya tiene', async () => {
    const user = userEvent.setup();
    const onDone = ask('many', ['a']);
    press('b');
    press('c');
    press('b');
    await user.click(screen.getByRole('button', { name: 'Listo' }));
    expect(onDone).toHaveBeenCalledExactlyOnceWith(['a', 'c']);
  });

  it('un recorrido solo sigue conexiones, y dice cuál falta', () => {
    ask('way');
    press('a');
    press('c');
    expect(useUi.getState().toast).toBe('No hay una conexión entre A y C.');
  });

  it('Esc cancela y el foco vuelve a donde estaba', async () => {
    const user = userEvent.setup();
    const from = document.createElement('button');
    const onDone = ask('many');
    act(() => useTimeline.getState().ask(undefined));
    document.body.append(from);
    from.focus();
    act(() => useTimeline.getState().ask({ want: 'many', onDone }));
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Elegir en el lienzo' }));
    press('a');
    await user.keyboard('{Escape}');
    expect(onDone).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(from);
  });
});
