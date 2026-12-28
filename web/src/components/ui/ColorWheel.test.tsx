// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setupDom } from '../../test/setup-dom';
import { ColorWheel } from './ColorWheel';

setupDom();

const put = vi.fn<(hex: string) => void>();

function Held({ start }: { start: string }) {
  const [hex, setHex] = useState(start);
  return (
    <ColorWheel
      hex={hex}
      onChange={(next) => {
        put(next);
        setHex(next);
      }}
    />
  );
}

const ring = (): HTMLElement => screen.getByRole('slider', { name: 'Tono' });
const square = (): HTMLElement => screen.getByRole('slider', { name: 'Intensidad y luz' });

/** jsdom has no sizes and does not capture pointers. */
function sized(el: HTMLElement): HTMLElement {
  let held = false;
  el.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);
  el.setPointerCapture = () => void (held = true);
  el.hasPointerCapture = () => held;
  return el;
}

describe('ColorWheel', () => {
  beforeEach(() => put.mockClear());

  it('shows the colour that it is given', () => {
    render(<ColorWheel hex="#ff0000" onChange={put} />);
    expect(ring().getAttribute('aria-valuenow')).toBe('0');
    expect(square().getAttribute('aria-valuetext')).toBe('intensidad 100%, luz 100%');
  });

  it('turns the tone with the pointer, only while it is held', () => {
    render(<Held start="#ff0000" />);
    const el = sized(ring());
    fireEvent.pointerMove(el, { clientX: 100, clientY: 50 });
    expect(put).not.toHaveBeenCalled();
    fireEvent.pointerDown(el, { clientX: 100, clientY: 50, button: 0 });
    expect(put).toHaveBeenLastCalledWith('#80ff00');
    fireEvent.pointerMove(el, { clientX: 50, clientY: 100 });
    expect(put).toHaveBeenLastCalledWith('#00ffff');
    expect(ring().getAttribute('aria-valuenow')).toBe('180');
  });

  it('gives the strength and the light in the square, also out of its edges', () => {
    render(<Held start="#ff0000" />);
    const el = sized(square());
    fireEvent.pointerDown(el, { clientX: 50, clientY: 0, button: 0 });
    expect(put).toHaveBeenLastCalledWith('#ff8080');
    fireEvent.pointerMove(el, { clientX: 400, clientY: -30 });
    expect(put).toHaveBeenLastCalledWith('#ff0000');
  });

  it('keeps the tone through white and black', () => {
    render(<Held start="#0000ff" />);
    const el = sized(square());
    fireEvent.pointerDown(el, { clientX: 0, clientY: 0, button: 0 });
    expect(put).toHaveBeenLastCalledWith('#ffffff');
    fireEvent.pointerMove(el, { clientX: 100, clientY: 100 });
    expect(put).toHaveBeenLastCalledWith('#000000');
    fireEvent.pointerMove(el, { clientX: 100, clientY: 0 });
    expect(put).toHaveBeenLastCalledWith('#0000ff');
  });

  it('moves with the arrows, and gives a grey some colour when its tone turns', () => {
    render(<Held start="#808080" />);
    fireEvent.keyDown(ring(), { key: 'ArrowRight' });
    expect(ring().getAttribute('aria-valuenow')).toBe('4');
    expect(square().getAttribute('aria-valuenow')).toBe('60');
    fireEvent.keyDown(square(), { key: 'ArrowRight', shiftKey: true });
    expect(square().getAttribute('aria-valuenow')).toBe('75');
    put.mockClear();
    fireEvent.keyDown(square(), { key: 'a' });
    expect(put).not.toHaveBeenCalled();
  });
});
