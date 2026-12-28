// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { setupDom } from '../../test/setup-dom';
import { Combobox, rankItems } from './Combobox';

setupDom();

const ITEMS = [{ value: 'gcp.cloudrun' }, { value: 'gcp.pubsub' }];

function open(value = ''): ReturnType<typeof vi.fn<(next: string) => void>> {
  const onCommit = vi.fn<(next: string) => void>();
  render(<Combobox id="t" value={value} onCommit={onCommit} suggest={(q) => rankItems(ITEMS, q)} check={(name) => (name === '' || ITEMS.some((it) => it.value === name) ? undefined : `No: ${name}`)} />);
  return onCommit;
}

describe('Combobox', () => {
  it('writes nothing while a name is typed, and once when it is taken from the list', async () => {
    const onCommit = open();
    await userEvent.type(screen.getByRole('combobox'), 'pub');
    expect(onCommit).not.toHaveBeenCalled();
    await userEvent.keyboard('{Enter}');
    expect(onCommit).toHaveBeenCalledExactlyOnceWith('gcp.pubsub');
  });

  it('says what is wrong with a name that does not exist when the field is left, until it is typed again', async () => {
    const onCommit = open('gcp.pubsub');
    const field = screen.getByRole('combobox');
    await userEvent.clear(field);
    await userEvent.type(field, 'zzz{Enter}');
    expect(screen.getByRole('alert').textContent).toBe('No: zzz');
    expect(onCommit).not.toHaveBeenCalled();
    await userEvent.type(field, 'g');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
