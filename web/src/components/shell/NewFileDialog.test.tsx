// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api, panelDataUrl, resetPanelDataCache } from '../../api/client';
import type { PreviewMeta } from '../../api/schemas';
import { useUi } from '../../store/ui';
import { useWorkspace } from '../../store/workspace';
import { json, liveFile, setupDom, stubFetch, type FetchCall } from '../../test/setup-dom';
import { NewFileDialog } from './NewFileDialog';
import { resetTemplateCache } from './start/templates';

const previewMock = vi.hoisted(() =>
  vi.fn<(file: string, text: string, page?: string, signal?: AbortSignal, use?: 'canvas' | 'thumbnail') => Promise<{ html: string; meta: PreviewMeta | undefined }>>(),
);

vi.mock('../../drawing/index', () => ({ drawing: { preview: previewMock, convert: vi.fn(), sheet: vi.fn(), start: vi.fn() } }));

setupDom();

beforeEach(() => {
  resetPanelDataCache();
  previewMock.mockReset();
  previewMock.mockRejectedValue(new ApiError(422, 'x'));
});

const TYPE_LABELS = ['Flujo', 'Arquitectura', 'Secuencia', 'Entidad-relación', 'Clases', 'Estados', 'Gantt', 'Mapa mental', 'Git', 'Gráfico', 'Wireframe', 'Sankey', 'Tema de eventos', 'Documento con páginas'];

function server(created: string): FetchCall[] {
  return stubFetch(({ url, method }) => {
    if (url === '/api/new' && method === 'POST') return json({ path: created });
    if (url === '/api/files') return json({ dir: 'specs', files: [liveFile(created, 'flow', 'json')] });
    if (url.startsWith('/api/source')) return new Response('{}');
    return new Response('inesperado', { status: 500 });
  });
}

function renderDialog(onClose = vi.fn()) {
  const user = userEvent.setup();
  render(<NewFileDialog open onClose={onClose} />);
  const types = within(screen.getByRole('group', { name: 'Elige un tipo y se abre' }));
  const format = within(screen.getByRole('radiogroup', { name: 'Formato' }));
  return { user, onClose, types, format, name: screen.getByLabelText('Nombre (opcional)') };
}

const createCalls = (calls: readonly FetchCall[]): unknown[] => calls.filter((c) => c.url === '/api/new').map((c) => c.body);

const speak = (language: string): void => void vi.spyOn(navigator, 'language', 'get').mockReturnValue(language);

afterEach(() => vi.restoreAllMocks());

describe('NewFileDialog', () => {
  it('ofrece los 14 tipos como botones, sin botón «Crear»', () => {
    server('x.json');
    const { types } = renderDialog();
    expect(types.getAllByRole('button').map((b) => b.textContent)).toEqual(TYPE_LABELS);
    expect(screen.queryByRole('button', { name: 'Crear' })).toBeNull();
  });

  it.each(['es-CL', 'en-US'])('un clic en el tipo crea sin nombre, abre y cierra, en español con el navegador en %s', async (language) => {
    const name = 'Nuevo diagrama';
    speak(language);
    const calls = server(`${name}.oak`);
    const { user, onClose, types } = renderDialog();
    expect(screen.getByPlaceholderText(name)).toBeTruthy();
    await user.click(types.getByRole('button', { name: 'Gantt' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(createCalls(calls)).toEqual([{ name, type: 'gantt', format: 'oak' }]);
    expect(useWorkspace.getState().current).toBe(`${name}.oak`);
    expect(useUi.getState().toast).toBe(`Creado ${name}.oak`);
  });

  it('usa el nombre escrito, y Enter crea un flujo', async () => {
    const calls = server('plan.oak');
    const { user, onClose, name } = renderDialog();
    await user.type(name, '  plan {Enter}');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(createCalls(calls)).toEqual([{ name: 'plan', type: 'flow', format: 'oak' }]);
  });

  it('un doble clic crea un solo diagrama', async () => {
    server('x.oak');
    const create = vi.spyOn(api, 'create').mockReturnValue(new Promise(() => undefined));
    const { user, types } = renderDialog();
    await user.dblClick(types.getByRole('button', { name: 'Flujo' }));
    expect(create).toHaveBeenCalledTimes(1);
    expect(types.getByRole('button', { name: 'Gantt' })).toHaveProperty('disabled', true);
  });

  it('el selector de formato escribe newFormat y se usa al crear', async () => {
    const calls = server('plan.json');
    const { user, types, format, name } = renderDialog();
    expect(format.getByRole('radio', { name: '.oak' }).getAttribute('aria-checked')).toBe('true');
    await user.click(format.getByRole('radio', { name: 'JSON' }));
    expect(useUi.getState().newFormat).toBe('json');
    await user.type(name, 'plan');
    await user.click(types.getByRole('button', { name: 'Flujo' }));
    await waitFor(() => expect(createCalls(calls)).toEqual([{ name: 'plan', type: 'flow', format: 'json' }]));
  });

  it('muestra el error del servidor, no cierra y deja reintentar', async () => {
    stubFetch(() => json({ error: 'Disco lleno' }, 500));
    const { user, onClose, types } = renderDialog();
    await user.click(types.getByRole('button', { name: 'Flujo' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Disco lleno'));
    expect(onClose).not.toHaveBeenCalled();
    expect(types.getByRole('button', { name: 'Flujo' })).toHaveProperty('disabled', false);
  });

  it('«Desde plantilla» crea al elegir una, con su título como nombre', async () => {
    resetTemplateCache();
    const calls = stubFetch(({ url, method }) => {
      if (url === panelDataUrl('templates/es.json')) return json([{ id: 'aprobacion', title: 'Aprobación', description: 'd', type: 'flow', format: 'oak', content: 'flow\n' }]);
      if (url === '/api/new' && method === 'POST') return json({ path: 'Aprobación.oak' }, 201);
      if (url === '/api/files') return json({ dir: 'specs', files: [liveFile('Aprobación.oak', 'flow', 'oak')] });
      return new Response('flow\n');
    });
    const { user, onClose } = renderDialog();
    await user.click(screen.getByRole('tab', { name: 'Desde plantilla' }));
    await user.click(await screen.findByRole('button', { name: 'Usar plantilla: Aprobación' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(createCalls(calls)).toEqual([{ name: 'Aprobación', template: 'aprobacion' }]);
    expect(useWorkspace.getState().current).toBe('Aprobación.oak');
  });
});
