// @vitest-environment jsdom
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CloudDoc } from '../../../api/cloud';
import { useDoc } from '../../../store/doc';
import { currentInsets, EDGE, useUi } from '../../../store/ui';
import { useWorkspace } from '../../../store/workspace';
import { useMode } from '../../../sync/mode';
import { liveFile, setupDom } from '../../../test/setup-dom';
import { ExpiryBanner } from '../../cloud/ExpiryBanner';
import { useCloud } from '../../cloud/state';
import { Notices } from './Notices';
import { InNotices } from './places';

setupDom();

const DOC: CloudDoc = { id: 'd1', title: 'Pedidos', format: 'oak', kind: 'flow', updatedAt: '2026-12-17T10:00:00Z', expiresAt: new Date(Date.now() + 6.5 * 86_400_000).toISOString(), role: 'owner' };

const at = (width: number, showCode = false): void => {
  useUi.setState({ viewport: width, viewportHeight: 900, showCode });
};
const stack = (): HTMLElement => screen.getByRole('group', { name: 'Avisos' });

afterEach(() => {
  sessionStorage.clear();
  useCloud.setState({ current: undefined });
});

describe('Notices', () => {
  it('says a conflict with the disk only while the code panel is hidden', async () => {
    const resolve = vi.fn(async () => undefined);
    at(1440);
    useDoc.setState({ diskConflict: true, resolveConflict: resolve });
    const { unmount } = render(<Notices />);
    await userEvent.click(screen.getByRole('button', { name: 'Recargar del disco' }));
    expect(resolve).toHaveBeenLastCalledWith('disk');
    await userEvent.click(screen.getByRole('button', { name: 'Conservar mis cambios' }));
    expect(resolve).toHaveBeenLastCalledWith('mine');
    unmount();
    at(1440, true);
    render(<Notices />);
    expect(within(stack()).queryByRole('alert')).toBeNull();
  });

  it('offers to convert an imported format', () => {
    at(1440);
    useWorkspace.setState({ files: [liveFile('a.mmd', 'flow', 'mermaid')], current: 'a.mmd' });
    useDoc.setState({ file: 'a.mmd', text: 'flowchart TD\n a-->b' });
    render(<Notices />);
    expect(within(stack()).getByRole('note').querySelectorAll('button')).toHaveLength(2);
  });

  it('leaves the drawing of a phone alone while a panel is open, but for what is urgent', () => {
    at(390);
    useWorkspace.setState({ files: [liveFile('a.mmd', 'flow', 'mermaid')], current: 'a.mmd' });
    useDoc.setState({ file: 'a.mmd', text: 'flowchart TD\n a-->b' });
    render(<Notices />);
    const frame = stack().firstElementChild;
    expect(frame?.className).not.toContain('role=note');
    act(() => useUi.getState().setSide(true));
    expect(frame?.className).toContain('[&_[role=note]]:hidden');
  });

  it('holds the notices of the shared document, short, with the whole sentence for screen readers', () => {
    at(1440);
    useMode.setState({ google: true });
    useCloud.setState({ current: DOC });
    render(
      <>
        <Notices />
        <InNotices>
          <ExpiryBanner />
        </InNotices>
      </>,
    );
    const note = within(stack()).getByRole('note');
    expect(note.textContent).toContain('Se borra en 7 días');
    expect(note.textContent).toContain('Este diagrama se borra en 7 días');
    expect(within(note).getByRole('button', { name: 'Entrar con Google para guardarlo' }).textContent).toBe('Entrar para guardarlo');
    expect(within(note).queryByRole('button', { name: 'Ocultar el aviso' })).toBeNull();
  });

  it('gives the canvas the room that the guest notice takes on a phone, and takes it back', () => {
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(40);
    useCloud.setState({ current: DOC });
    at(390);
    const { unmount } = render(<ExpiryBanner />);
    expect(currentInsets().top).toBe(76 + 40 + EDGE);
    act(() => at(1440));
    expect(currentInsets().top).toBe(76);
    act(() => at(390));
    unmount();
    expect(currentInsets().top).toBe(76);
    height.mockRestore();
  });

  it('folds the guest notice on a phone for the rest of the session', async () => {
    at(390);
    useCloud.setState({ current: DOC });
    const { unmount } = render(<ExpiryBanner />);
    expect(screen.getByRole('button', { name: /Descargar|Entrar/ }).className).toContain('pointer-coarse:min-h-11');
    await userEvent.click(screen.getByRole('button', { name: 'Ocultar el aviso' }));
    expect(screen.queryByRole('note')).toBeNull();
    unmount();
    render(<ExpiryBanner />);
    await userEvent.click(screen.getByRole('button', { name: 'Ver el aviso' }));
    expect(screen.getByRole('note')).toBeTruthy();
  });
});
