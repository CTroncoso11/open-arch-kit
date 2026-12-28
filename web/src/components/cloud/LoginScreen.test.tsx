// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { useMode } from '../../sync/mode';
import { json, setupDom, stubFetch } from '../../test/setup-dom';
import { LoginScreen } from './LoginScreen';
import { useCloud } from './state';

setupDom();

const ANA = { id: 'u1', name: 'Ana', kind: 'local' };

beforeEach(() => {
  useCloud.setState({ user: null, docs: [], listed: false, listError: '', current: undefined });
});

describe('LoginScreen', () => {
  it('asks for a name in local mode and signs in with it', async () => {
    useMode.setState({ mode: 'local', google: false, guestDays: 7 });
    const calls = stubFetch(({ url }) => (url === '/api/cloud/me' ? json(ANA) : json({})));
    const user = userEvent.setup();
    render(<LoginScreen />);
    expect(screen.queryByRole('button', { name: 'Continuar como invitado' })).toBeNull();
    expect(screen.getByText('Entrar a Oak')).toBeTruthy();
    await user.type(screen.getByLabelText('Tu nombre'), '  Ana  ');
    await user.click(screen.getByRole('button', { name: 'Entrar' }));
    await waitFor(() => expect(useCloud.getState().user).toEqual(ANA));
    expect(calls[0]).toEqual({ url: '/api/cloud/auth/local', method: 'POST', body: { name: 'Ana' } });
  });

  it('offers Google first and guest access with the expiry note in the cloud', async () => {
    useMode.setState({ mode: 'cloud', google: true, guestDays: 7 });
    const calls = stubFetch(({ url }) => (url === '/api/cloud/me' ? json({ ...ANA, kind: 'guest' }) : json({})));
    const user = userEvent.setup();
    render(<LoginScreen />);
    expect(screen.queryByLabelText('Tu nombre')).toBeNull();
    expect(screen.getByText('Como invitado, tus diagramas se borran a los 7 días.')).toBeTruthy();
    const google = screen.getByRole('link', { name: 'Continuar con Google' });
    expect(google.getAttribute('href')).toBe('/api/cloud/auth/google');
    expect(google.compareDocumentPosition(screen.getByRole('button', { name: 'Continuar como invitado' }))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    await user.click(screen.getByRole('button', { name: 'Continuar como invitado' }));
    await waitFor(() => expect(useCloud.getState().user?.kind).toBe('guest'));
    expect(calls[0]?.url).toBe('/api/cloud/auth/guest');
  });

  it('hides Google when the server has no Google login', () => {
    useMode.setState({ mode: 'cloud', google: false, guestDays: 7 });
    stubFetch(() => json({}));
    render(<LoginScreen />);
    expect(screen.queryByRole('link', { name: 'Continuar con Google' })).toBeNull();
  });

  it('shows the server message when the login fails', async () => {
    useMode.setState({ mode: 'local', google: false, guestDays: 7 });
    stubFetch(() => json({ statusCode: 400, message: ['name no puede estar vacío'] }, 400));
    const user = userEvent.setup();
    render(<LoginScreen />);
    await user.type(screen.getByLabelText('Tu nombre'), 'Ana');
    await user.click(screen.getByRole('button', { name: 'Entrar' }));
    expect((await screen.findByRole('alert')).textContent).toBe('name no puede estar vacío');
  });
});
