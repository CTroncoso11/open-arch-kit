// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { setupDom } from '../../test/setup-dom';
import { placeAt } from '../../test/inplace';
import { openPartDoc } from '../inspector/parts/test-utils';
import { withBrand } from '../styles/pack-fixture';
import { InlineTextEditor } from './InlineTextEditor';

setupDom();

function open(text: string, onDone: (text: string | undefined) => void = () => undefined): HTMLTextAreaElement {
  openPartDoc(withBrand({ type: 'flow', values: { version: '2.1', cliente: 'Ana' }, nodes: [{ id: 'a', label: 'A' }], edges: [] }), 'flow');
  render(<InlineTextEditor text={text} place={placeAt({ left: 0, top: 0, width: 100, height: 30 })} label="Renombrar" multiline onDone={onDone} />);
  return screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Renombrar' });
}
const options = (): string[] => screen.queryAllByRole('option').map((option) => option.textContent ?? '');

describe('the constants in the text of the canvas', () => {
  it('come after {{, with their values, also those of a package, and Enter writes the chosen one', async () => {
    const done = vi.fn<(text: string | undefined) => void>();
    const field = open('Oak {{version}}', done);
    expect(field.value).toBe('Oak {{version}}');
    expect(options()).toEqual([]);
    await userEvent.clear(field);
    await userEvent.type(field, 'Hola {{{{');
    expect(options()).toEqual(['clienteAna', 'productAtlas', 'version2.1']);
    expect(field.getAttribute('aria-activedescendant')).toBe(screen.getAllByRole('option')[0]?.id);
    await userEvent.keyboard('{ArrowUp}');
    expect(screen.getByRole('option', { selected: true }).textContent).toBe('version2.1');
    await userEvent.keyboard('{Enter}');
    expect(field.value).toBe('Hola {{version}}');
    expect(field.selectionStart).toBe(field.value.length);
    expect(options()).toEqual([]);
    expect(done).not.toHaveBeenCalled();
    await userEvent.keyboard('{Enter}');
    expect(done).toHaveBeenCalledWith('Hola {{version}}');
  });

  it('takes the place of the name that was there, without a second end', async () => {
    const field = open('Oak {{version}} hoy');
    fireEvent.change(field, { target: { value: 'Oak {{c}} hoy' } });
    field.setSelectionRange(7, 7);
    fireEvent.select(field);
    expect(options()).toEqual(['clienteAna']);
    await userEvent.click(screen.getByRole('option'));
    expect(field.value).toBe('Oak {{cliente}} hoy');
    expect(field.selectionStart).toBe('Oak {{cliente}}'.length);
  });

  it('Escape closes the list first, and then the text', async () => {
    const done = vi.fn<(text: string | undefined) => void>();
    const field = open('', done);
    await userEvent.type(field, '{{{{');
    await userEvent.keyboard('{Escape}');
    expect(options()).toEqual([]);
    expect(done).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');
    expect(done).toHaveBeenCalledWith(undefined);
  });
});
