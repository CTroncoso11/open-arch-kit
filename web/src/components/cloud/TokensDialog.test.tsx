// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiToken } from '../../api/cloud';
import { useUi } from '../../store/ui';
import { json, setupDom, stubFetch, type FetchCall } from '../../test/setup-dom';
import { TokensDialog } from './TokensDialog';

const copied = vi.hoisted(() => ({ texts: [] as string[] }));

vi.mock('../../export/clipboard', () => ({
  copyText: async (text: string): Promise<void> => {
    copied.texts.push(text);
  },
}));

setupDom();

const SECRET = 'oak_secreto';

function server(initial: ApiToken[]): FetchCall[] {
  let tokens = [...initial];
  return stubFetch(({ url, method }) => {
    if (url === '/api/cloud/tokens' && method === 'GET') return json(tokens);
    if (url === '/api/cloud/tokens' && method === 'POST') {
      tokens = [{ id: 't-new', name: 'Mi PC', createdAt: '2026-12-17T10:00:00Z', lastUsedAt: null }, ...tokens];
      return json({ id: 't-new', token: SECRET }, 201);
    }
    if (url.startsWith('/api/cloud/tokens/') && method === 'DELETE') return new Response(null, { status: 204 });
    return new Response('inesperado', { status: 500 });
  });
}

beforeEach(() => {
  copied.texts = [];
});

describe('TokensDialog', () => {
  it('creates a token, shows it once and copies it', async () => {
    const calls = server([]);
    const user = userEvent.setup();
    const { rerender } = render(<TokensDialog open onClose={() => undefined} />);
    await screen.findByText('Todavía no hay tokens.');
    expect(screen.getByText('open-arch-kit link --token')).toBeTruthy();
    await user.type(screen.getByLabelText('Nombre'), 'Mi PC');
    await user.click(screen.getByRole('button', { name: 'Crear token' }));
    const field = await screen.findByRole('textbox', { name: 'Token creado' });
    expect((field as HTMLInputElement).value).toBe(SECRET);
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ name: 'Mi PC' });
    const list = within(screen.getByRole('region', { name: 'Tus tokens' }));
    expect(list.getByText('Sin usar')).toBeTruthy();
    expect(list.queryByText(SECRET)).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Copiar' }));
    await waitFor(() => expect(copied.texts).toEqual([SECRET]));
    expect(useUi.getState().toast).toBe('Token copiado');

    await user.click(screen.getByRole('button', { name: 'Cerrar' }));
    rerender(<TokensDialog open={false} onClose={() => undefined} />);
    rerender(<TokensDialog open onClose={() => undefined} />);
    expect(screen.queryByRole('textbox', { name: 'Token creado' })).toBeNull();
  });

  it('lists the tokens and revokes one only after confirming', async () => {
    const calls = server([{ id: 'abc', name: 'Servidor CI', createdAt: '2026-12-01T10:00:00Z', lastUsedAt: '2026-12-16T10:00:00Z' }]);
    const user = userEvent.setup();
    render(<TokensDialog open onClose={() => undefined} />);
    const list = within(await screen.findByRole('region', { name: 'Tus tokens' }));
    await list.findByText('Servidor CI');
    expect(list.getByText(/^Usado /)).toBeTruthy();
    await user.click(list.getByRole('button', { name: 'Revocar el token Servidor CI' }));
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    await user.click(list.getByRole('button', { name: 'Sí, revocar' }));
    await waitFor(() => expect(screen.getByText('Todavía no hay tokens.')).toBeTruthy());
    expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/cloud/tokens/abc')).toBe(true);
    expect(useUi.getState().toast).toBe('Token revocado');
  });

  it('revoking the token just created also clears the one-time box', async () => {
    server([]);
    const user = userEvent.setup();
    render(<TokensDialog open onClose={() => undefined} />);
    await user.type(screen.getByLabelText('Nombre'), 'Mi PC');
    await user.click(screen.getByRole('button', { name: 'Crear token' }));
    await screen.findByRole('textbox', { name: 'Token creado' });
    const list = within(screen.getByRole('region', { name: 'Tus tokens' }));
    await user.click(await list.findByRole('button', { name: 'Revocar el token Mi PC' }));
    await user.click(list.getByRole('button', { name: 'Sí, revocar' }));
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Token creado' })).toBeNull());
  });
});
