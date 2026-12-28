// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setupDom } from '../../test/setup-dom';
import { ColorWell } from '../styles/ColorList';
import { ColorPicker } from './ColorPicker';
import { COLOR_EVERY_MS } from './usePacedColor';

setupDom();

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

type Said = [value: string | undefined, typing: boolean][];

function Held({ said }: { said: Said }) {
  const [value, setValue] = useState<string>();
  return (
    <ColorPicker
      value={value}
      swatches={[]}
      onChange={(next, typing) => {
        said.push([next, typing]);
        setValue(next);
      }}
    />
  );
}

const well = (): HTMLInputElement => {
  const input = document.querySelector<HTMLInputElement>('input[type=color]');
  if (!input) throw new Error('no colour input');
  return input;
};
const over = (hex: string): boolean => fireEvent.input(well(), { target: { value: hex } });
const wait = (ms: number): void => act(() => void vi.advanceTimersByTime(ms));

describe('ColorPicker', () => {
  it('drops the colours in between and keeps the last one', () => {
    const said: Said = [];
    render(<Held said={said} />);
    for (let i = 10; i < 60; i += 1) over(`#0000${i}`);
    expect(said).toEqual([['#000010', true]]);
    wait(COLOR_EVERY_MS);
    expect(said).toEqual([['#000010', true], ['#000059', true]]);
    wait(COLOR_EVERY_MS * 5);
    expect(said).toHaveLength(2);
  });

  it('shows the colour under the pointer while it waits', () => {
    render(<Held said={[]} />);
    over('#000010');
    over('#ab12cd');
    expect(well().value).toBe('#ab12cd');
    expect(screen.getByRole<HTMLInputElement>('textbox').value).toBe('#ab12cd');
  });

  it('gives the short form of a colour to the picker of the system in its long one', () => {
    render(<ColorPicker value="#c30" swatches={[]} onChange={vi.fn()} />);
    expect(well().value).toBe('#cc3300');
  });

  it('sends what is waiting when it closes, to what it was opened for', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender, unmount } = render(<ColorPicker value={undefined} swatches={[]} onChange={first} />);
    over('#000010');
    over('#ab12cd');
    rerender(<ColorPicker value={undefined} swatches={[]} onChange={second} />);
    unmount();
    expect(first.mock.calls).toEqual([['#000010', true], ['#ab12cd', true]]);
    expect(second).not.toHaveBeenCalled();
  });
});

describe('ColorPicker with transparency', () => {
  const bar = (): HTMLInputElement => screen.getByRole<HTMLInputElement>('slider');
  const box = (): HTMLInputElement => screen.getByRole<HTMLInputElement>('textbox');
  const write = (text: string): void => {
    fireEvent.focus(box());
    fireEvent.change(box(), { target: { value: text } });
    fireEvent.blur(box());
  };

  it('has the bar only where a colour takes it, and once there is a colour', () => {
    const { rerender } = render(<ColorPicker value="#112233" swatches={[]} onChange={vi.fn()} />);
    expect(screen.queryByRole('slider')).toBeNull();
    rerender(<ColorPicker alpha value={undefined} swatches={[]} onChange={vi.fn()} />);
    expect(screen.queryByRole('slider')).toBeNull();
    rerender(<ColorPicker alpha value="#11223380" swatches={[]} onChange={vi.fn()} />);
    expect(bar().value).toBe('50');
    expect(well().value).toBe('#112233');
    expect(box().value).toBe('#11223380');
  });

  it('moves the bar in one undo step and drops the two digits when nothing is seen through', () => {
    const change = vi.fn();
    render(<ColorPicker alpha value="#11223380" swatches={[]} onChange={change} />);
    fireEvent.change(bar(), { target: { value: '0' } });
    fireEvent.change(bar(), { target: { value: '40' } });
    fireEvent.change(bar(), { target: { value: '100' } });
    wait(COLOR_EVERY_MS);
    expect(change.mock.calls).toEqual([['#11223300', true], ['#112233', true]]);
  });

  it('keeps how much it covers when the colour changes', () => {
    const change = vi.fn();
    render(<ColorPicker alpha value="#11223380" swatches={[]} onChange={change} />);
    over('#aabbcc');
    expect(change.mock.calls).toEqual([['#aabbcc80', true]]);
  });

  it('takes the long form in the box only where the colour takes transparency', () => {
    const change = vi.fn();
    const { rerender } = render(<ColorPicker alpha value="#112233" swatches={[]} onChange={change} />);
    write('AABBCC80');
    expect(change.mock.calls).toEqual([['#aabbcc80', false]]);
    rerender(<ColorPicker value="#112233" swatches={[]} onChange={change} />);
    write('#abc8');
    expect(change).toHaveBeenCalledTimes(1);
    write('#abcf');
    expect(change).toHaveBeenLastCalledWith('#abcf', false);
  });
});

it('ColorWell keeps how much its colour covers', () => {
  const change = vi.fn();
  render(<ColorWell label="Marca" value="#11223380" onChange={change} />);
  expect(well().value).toBe('#112233');
  over('#aabbcc');
  expect(change).toHaveBeenCalledWith('#aabbcc80');
});

it('ColorWell paces its colours in the same way', () => {
  const change = vi.fn();
  render(<ColorWell label="Marca" value="#112233" onChange={change} />);
  for (const hex of ['#000010', '#000011', '#000012']) over(hex);
  wait(COLOR_EVERY_MS);
  expect(change.mock.calls).toEqual([['#000010'], ['#000012']]);
});
