// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ease } from 'oak-format/engine/model/kinds.js';
import { setupDom } from '../../test/setup-dom';
import { AngleDial } from './AngleDial';
import { DashPicker } from './DashPicker';
import { EasePicker } from './EasePicker';
import { NumberSlider, type NumberSliderProps } from './NumberSlider';

setupDom();

type Said<T> = [value: T | undefined, typing: boolean][];

/** Holds the value as the editor does and writes down every change. */
function Held<T>({ start, said, children }: { start: T | undefined; said: Said<T>; children: (value: T | undefined, change: (value: T | undefined, typing: boolean) => void) => React.ReactNode }) {
  const [value, setValue] = useState(start);
  return children(value, (next, typing) => {
    said.push([next, typing]);
    setValue(next);
  });
}

describe('NumberSlider', () => {
  const show = (props: Partial<NumberSliderProps> = {}, start?: number): Said<number> => {
    const said: Said<number> = [];
    render(
      <Held start={start} said={said}>
        {(value, onChange) => (
          <>
            <label htmlFor="n">Radio</label>
            <NumberSlider id="n" label="Radio" min={0} max={64} {...props} value={value} onChange={onChange} />
          </>
        )}
      </Held>,
    );
    return said;
  };
  const slider = (): HTMLInputElement => screen.getByRole('slider', { name: 'Radio, deslizador' });
  const box = (): HTMLInputElement => screen.getByLabelText('Radio');

  it('a missing value shows the usual one, and an empty box takes the key out', async () => {
    const said = show({ usual: 8 }, 20);
    expect([slider().value, box().value]).toEqual(['20', '20']);
    await userEvent.clear(box());
    await userEvent.tab();
    expect(said).toEqual([[undefined, false]]);
    expect([slider().value, box().value, box().placeholder]).toEqual(['8', '', '8']);
  });

  it('the slider edits while it moves, and the box while what is written is in the range', async () => {
    const said = show({ unit: 'px' }, 1);
    fireEvent.change(slider(), { target: { value: '12' } });
    await userEvent.clear(box());
    await userEvent.type(box(), '900{Enter}');
    expect(said).toEqual([[12, true], [9, false], [64, true]]);
    expect(slider().getAttribute('aria-valuetext')).toBe('64 px');
  });

  it('rests at the name that stands for a missing number, and says it, without a number in the box', () => {
    show({ rest: { at: 24, text: 'Normal' }, unit: 'px' });
    expect([slider().value, slider().getAttribute('aria-valuetext'), box().value, box().placeholder]).toEqual(['24', 'Normal', '', '']);
    fireEvent.change(slider(), { target: { value: '30' } });
    expect(slider().getAttribute('aria-valuetext')).toBe('30 px');
  });

  it('what is not a number does not go in the file', async () => {
    const said = show({}, 5);
    fireEvent.focus(box());
    fireEvent.change(box(), { target: { value: 'abc' } });
    fireEvent.blur(box());
    expect(said.every(([value]) => value === undefined)).toBe(true);
  });

  it('shows from 0 to 100 what the file keeps from 0 to 1', async () => {
    const said = show({ percent: true, min: 0, max: 1, step: 0.05, usual: 1 });
    expect([slider().max, slider().step, slider().value]).toEqual(['100', '5', '100']);
    fireEvent.change(slider(), { target: { value: '35' } });
    await userEvent.clear(box());
    await userEvent.type(box(), '7{Enter}');
    expect(said).toEqual([[0.35, true], [0.07, false]]);
  });

  it('the box takes more than the slider reaches', async () => {
    const said = show({ min: 200, max: 60_000, slideMax: 5000 }, 1200);
    expect(slider().max).toBe('5000');
    await userEvent.clear(box());
    await userEvent.type(box(), '30000{Enter}');
    expect(said).toEqual([[300, false], [3000, true], [30_000, true]]);
    expect([slider().value, box().value]).toEqual(['5000', '30000']);
  });
});

describe('AngleDial', () => {
  beforeEach(() => {
    let held = false;
    Element.prototype.setPointerCapture = vi.fn(() => void (held = true));
    Element.prototype.hasPointerCapture = vi.fn(() => held);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 40, 40));
  });
  const show = (start?: number, props: { min?: number; max?: number; usual?: number; zero?: 'up' } = {}): Said<number> => {
    const said: Said<number> = [];
    render(
      <Held start={start} said={said}>
        {(value, onChange) => <AngleDial id="a" label="Ángulo" {...props} value={value} onChange={onChange} />}
      </Held>,
    );
    return said;
  };
  const dial = (): HTMLElement => screen.getByRole('slider', { name: 'Ángulo, rueda' });

  it('turns with the pointer: 0 is to the right and it grows clockwise', () => {
    const said = show(undefined, { usual: 90 });
    expect(dial().getAttribute('aria-valuenow')).toBe('90');
    fireEvent.pointerMove(dial(), { clientX: 0, clientY: 20 });
    expect(said).toEqual([]);
    fireEvent.pointerDown(dial(), { clientX: 40, clientY: 20 });
    fireEvent.pointerMove(dial(), { clientX: 20, clientY: 40 });
    fireEvent.pointerMove(dial(), { clientX: 0, clientY: 20 });
    expect(said).toEqual([[0, true], [90, true], [180, true]]);
  });

  it('a turn has its 0 up and keeps the turns it has', () => {
    const said = show(720, { min: -3600, max: 3600, zero: 'up' });
    fireEvent.pointerDown(dial(), { clientX: 40, clientY: 20 });
    expect(said).toEqual([[810, true]]);
  });

  it('moves with the keyboard and stays inside its range', async () => {
    const said = show(350);
    dial().focus();
    await userEvent.keyboard('{ArrowUp}{Shift>}{ArrowRight}{/Shift}{Home}{ArrowLeft}');
    expect(said.map(([value]) => value)).toEqual([351, 360, 0, 0]);
  });
});

describe('DashPicker', () => {
  const show = (start?: readonly number[]): Said<readonly number[]> => {
    const said: Said<readonly number[]> = [];
    render(
      <Held start={start} said={said}>
        {(value, onChange) => (
          <>
            <label htmlFor="d">Trazos</label>
            <DashPicker id="d" label="Trazos" value={value} onChange={onChange} />
          </>
        )}
      </Held>,
    );
    return said;
  };
  const patterns = (): HTMLElement[] => within(screen.getByRole('group', { name: 'Trazos' })).getAllByRole('button');

  it('a ready pattern goes in with a press and out with another one', async () => {
    const said = show();
    expect(patterns()).toHaveLength(4);
    await userEvent.click(screen.getByRole('button', { name: 'Trazos: rayas cortas' }));
    expect(screen.getByLabelText('Trazos', { selector: 'input' })).toHaveProperty('value', '6 4');
    await userEvent.click(screen.getByRole('button', { name: 'Trazos: rayas cortas' }));
    expect(said).toEqual([[[6, 4], false], [undefined, false]]);
  });

  it('takes any lengths and says what is wrong with the ones it cannot', async () => {
    const said = show();
    const box = screen.getByLabelText('Trazos', { selector: 'input' });
    await userEvent.type(box, '10, 2.5 1{Enter}');
    expect(said).toEqual([[[10, 2.5, 1], false]]);
    await userEvent.clear(box);
    await userEvent.type(box, '900{Enter}');
    expect(said).toHaveLength(1);
    expect(screen.getByRole('alert').textContent).toMatch(/de 2-6 números de 0.5 a 64/);
    expect(box.getAttribute('aria-invalid')).toBe('true');
    await userEvent.clear(box);
    await userEvent.tab();
    expect(said.at(-1)).toEqual([undefined, false]);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('EasePicker', () => {
  const show = (start?: Ease): Said<Ease> => {
    const said: Said<Ease> = [];
    render(
      <Held start={start} said={said}>
        {(value, onChange) => (
          <>
            <label htmlFor="e">Ritmo</label>
            <EasePicker id="e" label="Ritmo" value={value} onChange={onChange} />
          </>
        )}
      </Held>,
    );
    return said;
  };
  const list = (): HTMLSelectElement => screen.getByLabelText('Ritmo');

  it('picks a name, and the usual one takes the key out', async () => {
    const said = show();
    expect(list().value).toBe('smooth');
    await userEvent.selectOptions(list(), 'back');
    await userEvent.selectOptions(list(), 'smooth');
    expect(said).toEqual([['back', false], [undefined, false]]);
  });

  it('an own curve starts from the one on screen and each number stays in its range', async () => {
    const said = show('linear');
    await userEvent.selectOptions(list(), 'own');
    expect(said).toEqual([[[0, 0, 1, 1], false]]);
    const time = screen.getByLabelText('Tiempo 1');
    await userEvent.clear(time);
    await userEvent.type(time, '5{Enter}');
    const value = screen.getByLabelText('Avance 2');
    await userEvent.clear(value);
    await userEvent.type(value, '1.4{Enter}');
    expect(said.at(-1)).toEqual([[1, 0, 1, 1.4], false]);
  });
});
