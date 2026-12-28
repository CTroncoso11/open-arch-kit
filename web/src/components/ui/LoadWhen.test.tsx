// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { lazy } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { setupDom } from '../../test/setup-dom';
import { LoadWhen } from './LoadWhen';

setupDom();

describe('LoadWhen', () => {
  it('loads its lazy part only once needed and keeps it mounted after', async () => {
    const load = vi.fn(async () => ({ default: () => <p>parte</p> }));
    const Part = lazy(load);
    const { rerender } = render(<LoadWhen when={false}><Part /></LoadWhen>);
    expect(load).not.toHaveBeenCalled();
    expect(screen.queryByText('parte')).toBeNull();

    rerender(<LoadWhen when><Part /></LoadWhen>);
    expect(await screen.findByText('parte')).toBeTruthy();

    rerender(<LoadWhen when={false}><Part /></LoadWhen>);
    expect(screen.getByText('parte')).toBeTruthy();
    expect(load).toHaveBeenCalledTimes(1);
  });
});
