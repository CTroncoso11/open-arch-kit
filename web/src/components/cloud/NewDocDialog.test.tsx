// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { panelDataUrl, resetPanelDataCache } from '../../api/client';
import { json, setupDom, stubFetch, type FetchCall } from '../../test/setup-dom';
import { resetTemplateCache } from '../shell/start/templates';
import { ImportDocDialog } from './ImportDocDialog';
import { NewDocDialog } from './NewDocDialog';
import { useCloud } from './state';

setupDom();

const STARTER = { type: 'sequence', title: 'Secuencia', participants: [] };

const doc = (id: string, title: string) => ({ id, title, format: 'json', kind: 'flow', updatedAt: '2026-12-22T10:00:00.000Z', expiresAt: null, role: 'owner', team: null });

function server(docs: readonly object[] = []): FetchCall[] {
  return stubFetch(({ url, method }) => {
    if (url === panelDataUrl('starters/es/sequence.json')) return json(STARTER);
    if (url === '/api/cloud/docs' && method === 'POST') return json({ id: 'nuevo' }, 201);
    if (url === '/api/cloud/docs') return json(docs);
    if (url === panelDataUrl('templates/es.json')) return json([]);
    return new Response('inesperado', { status: 500 });
  });
}

beforeEach(() => {
  resetPanelDataCache();
  resetTemplateCache();
  useCloud.setState({ docs: [], listed: false, space: null });
});
afterEach(() => vi.restoreAllMocks());

describe('NewDocDialog', () => {
  it('creates a blank document from the starter of the chosen type and opens it', async () => {
    const calls = server();
    const user = userEvent.setup();
    render(<NewDocDialog open onClose={() => undefined} />);
    await user.type(screen.getByLabelText('Nombre (opcional)'), 'Login');
    await user.click(screen.getByRole('radio', { name: 'JSON' }));
    await user.click(screen.getByRole('button', { name: 'Secuencia' }));
    await waitFor(() => expect(location.hash).toBe('#/d/nuevo'));
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ title: 'Login', format: 'json', content: { ...STARTER, title: 'Login' } });
  });

  it.each(['es-CL', 'en-US'])('without a name it takes the next free one, in Spanish with the browser in %s', async (language) => {
    const name = 'Nuevo diagrama';
    const expected = 'Nuevo diagrama (3)';
    vi.spyOn(navigator, 'language', 'get').mockReturnValue(language);
    const calls = server([doc('a', name), doc('b', `${name} (2)`)]);
    const user = userEvent.setup();
    render(<NewDocDialog open onClose={() => undefined} />);
    await user.click(screen.getByRole('button', { name: 'Secuencia' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ title: expected, content: { title: expected } }));
  });

  it('offers no pages starter', () => {
    server();
    render(<NewDocDialog open onClose={() => undefined} />);
    expect(screen.queryByRole('button', { name: /páginas/ })).toBeNull();
  });
});

describe('ImportDocDialog', () => {
  it('imports a .json file as a new document titled from its content', async () => {
    const calls = server();
    const user = userEvent.setup();
    render(<ImportDocDialog open onClose={() => undefined} />);
    const file = new File([JSON.stringify({ type: 'flow', title: 'Pagos', nodes: [], edges: [] })], 'pagos.json', { type: 'application/json' });
    await user.upload(screen.getByLabelText('Archivo'), file);
    await waitFor(() => expect((screen.getByLabelText('Título') as HTMLInputElement).value).toBe('Pagos'));
    await user.click(screen.getByRole('button', { name: 'Importar' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ title: 'Pagos', format: 'json', content: { type: 'flow', title: 'Pagos', nodes: [], edges: [] } });
  });

  it('refuses a file that is not a diagram', async () => {
    server();
    const user = userEvent.setup({ applyAccept: false });
    render(<ImportDocDialog open onClose={() => undefined} />);
    await user.upload(screen.getByLabelText('Archivo'), new File(['graph TD'], 'a.mmd'));
    expect((await screen.findByRole('alert')).textContent).toBe('Solo se importan archivos .json o .oak');
  });
});
