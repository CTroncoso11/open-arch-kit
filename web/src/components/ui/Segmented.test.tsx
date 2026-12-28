// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { setupDom } from '../../test/setup-dom';
import { Segmented } from './Segmented';

setupDom();

function Roles() {
  const [role, setRole] = useState('view');
  return <Segmented label="Permiso" options={['view', 'comment', 'edit'].map((value) => ({ value, label: value }))} value={role} onChange={setRole} />;
}

describe('Segmented', () => {
  it('is one Tab stop and moves the pick with the arrows, round the ends', async () => {
    const user = userEvent.setup();
    render(<Roles />);
    const radio = (name: string): HTMLElement => screen.getByRole('radio', { name });
    await user.tab();
    expect(document.activeElement).toBe(radio('view'));
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(radio('comment'));
    expect(radio('comment').getAttribute('aria-checked')).toBe('true');
    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(radio('edit').getAttribute('aria-checked')).toBe('true');
    await user.tab();
    expect(document.activeElement).toBe(document.body);
  });
});
