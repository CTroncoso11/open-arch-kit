// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { setupDom } from '../../test/setup-dom';
import { DATA_KINDS } from './kinds';
import { RemoveDatum } from './RemoveDatum';

setupDom();

const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });

it.each(DATA_KINDS)('a %s in use asks in sight, with the keyboard, and Escape gives it back', async (kind) => {
  const onRemove = vi.fn();
  render(<RemoveDatum kind={kind} name="x" places={() => ['una', 'dos']} onRemove={onRemove} />);
  const seen = vi.spyOn(Element.prototype, 'scrollIntoView');
  await userEvent.click(button('Quitar x'));
  const ask = screen.getByRole('group');
  expect(ask.textContent).toMatch(/^(El|La) \S+ x está en uso en 2 lugares: una, dos/);
  expect(seen.mock.contexts).toEqual([ask, button('Cancelar')]);
  expect(document.activeElement).toBe(button('Cancelar'));
  await userEvent.keyboard('{Escape}');
  expect(document.activeElement).toBe(button('Quitar x'));
  await userEvent.click(button('Quitar x'));
  await userEvent.click(button('Cancelar'));
  expect(document.activeElement).toBe(button('Quitar x'));
  expect(onRemove).not.toHaveBeenCalled();
  await userEvent.click(button('Quitar x'));
  await userEvent.click(button(/^Eliminar y /));
  expect(onRemove).toHaveBeenCalledExactlyOnceWith(true);
});

it('what nobody uses goes at once', async () => {
  const onRemove = vi.fn();
  render(<RemoveDatum kind="value" name="x" places={() => []} onRemove={onRemove} />);
  await userEvent.click(button('Quitar x'));
  expect(onRemove).toHaveBeenCalledExactlyOnceWith(false);
});
