// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InlineTextEditor } from '../components/canvas/InlineTextEditor';
import { FieldControl } from '../components/inspector/FieldControl';
import { useCanvas } from '../store/canvas';
import { useGestures } from '../store/gestures';
import { placeAt } from '../test/inplace';

const BOX = { x: 10, y: 20, w: 120, h: 40 };
const draft = () => useGestures.getState().draft;

describe('text shared while it is typed', () => {
  afterEach(() => {
    cleanup();
    useGestures.getState().setDraft(undefined);
  });

  it('the inline editor shows its text to the others over the element, and stops when it closes', () => {
    const view = render(<InlineTextEditor text="Cobrar" place={placeAt({ left: 0, top: 0, width: 100, height: 30 })} label="Renombrar" multiline={false} box={BOX} onDone={() => undefined} />);
    expect(draft()).toEqual({ box: BOX, value: 'Cobrar' });
    fireEvent.change(screen.getByLabelText('Renombrar'), { target: { value: 'Cobrar pago' } });
    expect(draft()).toEqual({ box: BOX, value: 'Cobrar pago' });
    view.unmount();
    expect(draft()).toBeUndefined();
  });

  it('the editor without a box (nothing to point at) shares nothing', () => {
    render(<InlineTextEditor text="x" place={placeAt({ left: 0, top: 0, width: 100, height: 30 })} label="Renombrar" multiline={false} onDone={() => undefined} />);
    expect(draft()).toBeUndefined();
  });

  it('the id field, written only when left, shows each keystroke next to its element and stops on leaving', () => {
    useCanvas.getState().setBoxes({ pago: BOX }, {});
    const rename = vi.fn<(next: string) => void>();
    render(<FieldControl def={{ k: 'id', label: 'ID', t: 'id' }} obj={{ id: 'pago' }} vocab={undefined} refs={[]} set={() => undefined} rename={rename} />);
    const input = screen.getByDisplayValue('pago');
    fireEvent.focus(input);
    expect(draft()).toBeUndefined();
    fireEvent.change(input, { target: { value: 'pago-v2' } });
    expect(draft()).toEqual({ box: BOX, value: 'pago-v2', field: 'id' });
    expect(rename).not.toHaveBeenCalled();
    fireEvent.blur(input);
    expect(rename).toHaveBeenCalledWith('pago-v2');
    expect(draft()).toBeUndefined();
  });
});
