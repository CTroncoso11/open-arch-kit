// @vitest-environment jsdom
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, panelDataUrl, resetPanelDataCache } from '../../../api/client';
import type { PreviewMeta } from '../../../api/schemas';
import type { Template } from '../../../api/templates';
import { DrawingError } from '../../../drawing/client';
import { useUi } from '../../../store/ui';
import { useWorkspace } from '../../../store/workspace';
import { useMode } from '../../../sync/mode';
import { json, liveFile, notFound, setupDom, stubFetch, type FetchCall } from '../../../test/setup-dom';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import { StartScreen } from './StartScreen';
import { resetTemplateCache } from './templates';

const previewMock = vi.hoisted(() =>
  vi.fn<(file: string, text: string, page?: string, signal?: AbortSignal, use?: 'canvas' | 'thumbnail') => Promise<{ html: string; meta: PreviewMeta | undefined }>>(),
);

vi.mock('../../../drawing/index', () => ({ drawing: { preview: previewMock, convert: vi.fn(), sheet: vi.fn(), start: vi.fn() } }));

setupDom();

const FILES = [liveFile('a.json', 'flow', 'json', 'Pedidos'), liveFile('b.oak', 'gantt', 'oak', 'Plan')];
const TEMPLATES: Template[] = [
  { id: 'aprobacion', title: 'Aprobación', description: 'Solicitud y revisión', type: 'flow', format: 'oak', content: 'flow\n' },
  { id: 'nube', title: 'API en la nube', description: 'Web, API y base de datos', type: 'architecture', format: 'json', content: '{}' },
];

function server(templates: Template[] | 'missing'): FetchCall[] {
  return stubFetch(({ url, method }) => {
    if (url === panelDataUrl('templates/es.json')) return templates === 'missing' ? notFound() : json(templates);
    if (url === '/api/new' && method === 'POST') return json({ path: 'mio.oak' }, 201);
    if (url === '/api/files') return json({ dir: '/w', files: [...FILES, liveFile('mio.oak', 'flow', 'oak')] });
    if (url.startsWith('/api/source')) return new Response('flow\n');
    return new Response('inesperado', { status: 500 });
  });
}

beforeEach(() => {
  resetPanelDataCache();
  resetTemplateCache();
  previewMock.mockReset();
  previewMock.mockRejectedValue(new ApiError(422, 'error'));
  useMode.setState({ mode: 'files', google: false, guestDays: 7 });
  useWorkspace.setState({ dir: '/w', files: FILES, ready: true });
});

describe('StartScreen', () => {
  it('lists recent files of this folder and every file', () => {
    server([]);
    localStorage.setItem('oak-recent', JSON.stringify({ '/w': ['b.oak', 'gone.json'] }));
    render(<StartScreen />);
    const recent = within(screen.getByRole('region', { name: 'Recientes' }));
    expect(recent.getAllByRole('button').map((b) => b.textContent)).toEqual([expect.stringContaining('Plan')]);
    const all = within(screen.getByRole('region', { name: 'Archivos de la carpeta' }));
    expect(all.getAllByRole('button')).toHaveLength(2);
  });

  it('opens a file on click', async () => {
    server([]);
    const user = userEvent.setup();
    render(<StartScreen />);
    await user.click(within(screen.getByRole('region', { name: 'Archivos de la carpeta' })).getByRole('button', { name: /Pedidos/ }));
    expect(useWorkspace.getState().current).toBe('a.json');
  });

  it('shows an empty state while there are no templates', async () => {
    server([]);
    render(<StartScreen />);
    expect(await screen.findByText(/Todavía no hay plantillas/)).toBeTruthy();
  });

  it('asks to reload when the template data file is gone', async () => {
    server('missing');
    render(<StartScreen />);
    expect(await screen.findByText(new RegExp(panelTexts().preview.newVersion))).toBeTruthy();
  });

  it('filters templates by type and falls back to the type icon when the preview fails', async () => {
    server(TEMPLATES);
    const user = userEvent.setup();
    render(<StartScreen />);
    const list = await screen.findByRole('list', { name: 'Plantillas' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: 'Arquitectura' }));
    expect(within(list).getAllByRole('listitem').map((li) => within(li).getByText(/Aprobación|API en la nube/).textContent)).toEqual(['API en la nube']);
    await waitFor(() => expect(list.querySelector('iframe')).toBeNull());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('tries a failed template preview again instead of keeping the rejection', async () => {
    server(TEMPLATES.slice(0, 1));
    previewMock.mockRejectedValueOnce(new ApiError(422, 'error')).mockResolvedValueOnce({ html: '<svg data-oak></svg>', meta: undefined });
    const first = render(<StartScreen />);
    await waitFor(() => expect(previewMock).toHaveBeenCalledTimes(1));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    first.unmount();
    render(<StartScreen />);
    await waitFor(() => expect(previewMock).toHaveBeenCalledTimes(2));
    expect(await screen.findByTitle('Vista previa: Aprobación')).toBeTruthy();
  });

  it.each([
    ['missing', panelTexts().preview.newVersion, panelTexts().preview.reload],
    ['unsupported', panelTexts().preview.unsupported, undefined],
  ] as const)('shows the canvas notice when a template preview fails with %s', async (reason, message, button) => {
    server(TEMPLATES);
    previewMock.mockRejectedValue(new DrawingError(reason, message));
    render(<StartScreen />);
    expect((await screen.findByRole('alert')).textContent).toContain(message);
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(1));
    if (button) expect(screen.getByRole('button', { name: button })).toBeTruthy();
    else expect(screen.queryByRole('button', { name: panelTexts().preview.reload })).toBeNull();
  });

  it('ofrece importar desde base de datos y abre su diálogo', async () => {
    server(TEMPLATES);
    const user = userEvent.setup();
    render(<StartScreen />);
    await user.click(screen.getByRole('button', { name: 'Importar desde base de datos…' }));
    const heading = await screen.findByRole('heading', { name: 'Importar desde base de datos' });
    expect(heading.closest('dialog')?.hasAttribute('open')).toBe(true);
  });

  it('oculta la importación desde base de datos en la nube', () => {
    server(TEMPLATES);
    useMode.setState({ mode: 'cloud' });
    render(<StartScreen />);
    expect(screen.queryByRole('button', { name: 'Importar desde base de datos…' })).toBeNull();
  });

  it('«Usar plantilla» creates the file at once, named as the template, and opens it', async () => {
    const calls = server(TEMPLATES);
    const user = userEvent.setup();
    render(<StartScreen />);
    await user.click(await screen.findByRole('button', { name: 'Usar plantilla: Aprobación' }));
    await waitFor(() => expect(useWorkspace.getState().current).toBe('mio.oak'));
    expect(calls.filter((c) => c.url === '/api/new').map((c) => c.body)).toEqual([{ name: 'Aprobación', template: 'aprobacion' }]);
    expect(useUi.getState().toast).toBe('Creado mio.oak');
  });

  it('says why a template could not be created', async () => {
    stubFetch(({ url }) => (url === panelDataUrl('templates/es.json') ? json(TEMPLATES) : url === '/api/new' ? json({ error: 'Disco lleno' }, 500) : new Response('error', { status: 422 })));
    const user = userEvent.setup();
    render(<StartScreen />);
    await user.click(await screen.findByRole('button', { name: 'Usar plantilla: Aprobación' }));
    await waitFor(() => expect(useUi.getState().toast).toBe('No se pudo crear el diagrama: Disco lleno'));
  });
});
