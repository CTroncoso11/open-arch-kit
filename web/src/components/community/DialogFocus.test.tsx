// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { PackageSummary } from '../../api/packages';
import { json, setupDom, stubFetch } from '../../test/setup-dom';
import { ReportDialog } from './ReportDialog';

setupDom();

const base: PackageSummary = {
  owner: 'oak',
  name: 'brand',
  title: 'Brand',
  description: '',
  author: 'Oak',
  license: 'CC0-1.0',
  level: 'public',
  kinds: ['styles'],
  version: 1,
  likes: 0,
  uses: 0,
  liked: false,
  favourite: false,
  mine: false,
  official: true,
  available: true,
  updatedAt: '2026-12-28T10:00:00Z',
};

function Opener() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Abrir
      </button>
      <ReportDialog open={open} onClose={() => setOpen(false)} package={base} />
    </>
  );
}

beforeEach(() => {
  stubFetch(() => json({ reported: true }));
});

describe('community dialogs', () => {
  it('give the keyboard back to the button that opened them', async () => {
    const user = userEvent.setup();
    render(<Opener />);
    const opener = screen.getByRole('button', { name: 'Abrir' });
    await user.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Reportar paquete' });
    await within(dialog).getByRole('button', { name: 'Cancelar' }).click();
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });
});
