// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { useUi } from '../../store/ui';
import { IDLE_SYNC, useSync } from '../../sync/status';
import { setupDom } from '../../test/setup-dom';
import { FullBanner, RefusedBanner, TooBigBanner } from './AccessLostBanner';
import { keepTalk, readTalks } from '../../assist/talk';
import { endSession, useCloud } from './state';

setupDom();

beforeEach(() => {
  useSync.setState(IDLE_SYNC);
});

describe('RefusedBanner', () => {
  it('says the document is now read-only, offers the refused text and goes away when dismissed', async () => {
    useSync.setState({ ...IDLE_SYNC, docId: 'd1', role: 'view', access: 'view', refused: { role: 'view', text: '{"type":"flow"}' } });
    render(<RefusedBanner />);
    expect(screen.getByRole('alert').textContent).toContain('Ahora solo puedes ver este diagrama');
    expect(screen.getByRole('button', { name: 'Descargar copia' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Entendido' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(useSync.getState().refused).toBeUndefined();
  });

  it('shows nothing while every change reached the server', () => {
    render(<RefusedBanner />);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('FullBanner', () => {
  it('says the document is full only while it is', () => {
    render(<FullBanner />);
    expect(screen.queryByRole('alert')).toBeNull();
    act(() => useSync.setState({ full: true }));
    expect(screen.getByRole('alert').textContent).toContain('Este diagrama está lleno');
    act(() => useSync.setState({ full: undefined }));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('TooBigBanner', () => {
  it('stays with a copy to download until the server takes the document again', () => {
    render(<TooBigBanner />);
    expect(screen.queryByRole('alert')).toBeNull();
    act(() => useSync.setState({ tooBig: true }));
    expect(screen.getByRole('alert').textContent).toContain('pasa el tamaño máximo');
    expect(screen.getByRole('button', { name: 'Descargar copia' })).toBeTruthy();
    act(() => useSync.setState({ lost: 'revoked' }));
    expect(screen.queryByRole('alert')).toBeNull();
    act(() => useSync.setState({ lost: undefined, tooBig: undefined }));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('endSession', () => {
  it('leaves no message of the old session on the login screen', () => {
    useCloud.setState({ user: { id: 'u1', name: 'Invitado', kind: 'guest' } });
    useUi.getState().notify('Restaurada «v1». Puedes deshacerlo.');
    useUi.getState().showNotice({ title: 'Aviso', items: ['x'] });
    endSession();
    expect(useCloud.getState().user).toBeNull();
    expect(useUi.getState()).toMatchObject({ toast: undefined, notice: undefined });
  });

  it('forgets the conversations with the assistant', () => {
    keepTalk({ dir: '', file: 'd1.oak' }, [{ prompt: 'Agrega B', summary: 'Listo.' }], true);
    endSession();
    expect(readTalks()).toEqual([]);
  });
});
