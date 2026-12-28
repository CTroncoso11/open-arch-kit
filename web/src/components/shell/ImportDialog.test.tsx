// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { SqlDialect } from '../../../../src/convert/to-sql/dialects.ts';
import { ApiError } from '../../api/client';
import { NETWORK_ERROR } from '../../api/errors';
import type { ConvertResult, ConvertTarget } from '../../api/schemas';
import { useUi } from '../../store/ui';
import { useWorkspace } from '../../store/workspace';
import { json, liveFile, notFound, setupDom, stubFetch, type FetchCall } from '../../test/setup-dom';
import { ImportDialog } from './ImportDialog';

const convertMock = vi.hoisted(() =>
  vi.fn<(text: string, to: ConvertTarget | 'sql', file?: string, dialect?: SqlDialect) => Promise<ConvertResult>>(),
);

vi.mock('../../drawing/index', () => ({ drawing: { preview: vi.fn(), convert: convertMock, sheet: vi.fn(), start: vi.fn() } }));

setupDom();

const MERMAID = 'flowchart LR\n  A --> B';
const SOURCE = '/api/source?file=';

/** A fake server whose disk starts with `existing`; PUT /api/source writes to it (with create: true, 409 when taken). */
function server(existing: readonly string[], answer: () => ConvertResult | Promise<ConvertResult>): FetchCall[] {
  const disk = new Map<string, string>(existing.map((p) => [p, '{}']));
  convertMock.mockReset();
  convertMock.mockImplementation(async () => answer());
  return stubFetch(({ url, method, body }) => {
    if (url === '/api/source' && method === 'PUT') {
      if (typeof body === 'object' && body !== null && 'file' in body && 'text' in body && typeof body.file === 'string' && typeof body.text === 'string') {
        if ('create' in body && body.create === true && disk.has(body.file)) return json({ error: `Ya existe ${body.file}.` }, 409);
        disk.set(body.file, body.text);
      }
      return new Response(null, { status: 204 });
    }
    if (url.startsWith(SOURCE)) {
      const text = disk.get(decodeURIComponent(url.slice(SOURCE.length)));
      return text === undefined ? notFound() : new Response(text);
    }
    if (url === '/api/files') return json({ dir: 'specs', files: [...disk.keys()].map((p) => liveFile(p, 'flow', 'oak')) });
    return new Response('inesperado', { status: 500 });
  });
}

function renderDialog() {
  const user = userEvent.setup();
  const onClose = vi.fn();
  render(<ImportDialog open onClose={onClose} />);
  return {
    user,
    onClose,
    text: screen.getByLabelText<HTMLTextAreaElement>('Texto'),
    name: screen.getByLabelText<HTMLInputElement>('Nombre del archivo nuevo'),
    source: screen.getByLabelText<HTMLSelectElement>('Formato de origen'),
    file: screen.getByLabelText<HTMLInputElement>('Archivo'),
  };
}

describe('ImportDialog', () => {
  it('convierte y crea el archivo con el siguiente nombre libre si el primero existe', async () => {
    const calls = server(['flujo.oak'], () => ({ text: 'flow\n', losses: ['estilos de clase', 'subgrafo vacío'], from: 'mermaid' }));
    const { user, onClose, text, name, source } = renderDialog();
    expect(screen.getByRole('option', { name: 'Oak (.oak)' })).toBeTruthy();
    await user.click(text);
    await user.paste(MERMAID);
    await user.type(name, 'flujo');
    await user.selectOptions(source, 'mermaid');
    await user.click(screen.getByRole('button', { name: 'Importar' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(convertMock).toHaveBeenCalledWith(MERMAID, 'oak', 'flujo.mmd');
    expect(calls.slice(0, 2).map((c) => [`${c.method} ${c.url}`, c.body])).toEqual([
      ['PUT /api/source', { file: 'flujo.oak', text: 'flow\n', create: true }],
      ['PUT /api/source', { file: 'flujo-2.oak', text: 'flow\n', create: true }],
    ]);
    expect(calls.some((c) => c.method === 'GET' && c.url === `${SOURCE}flujo-3.oak`)).toBe(false);
    expect(useWorkspace.getState().current).toBe('flujo-2.oak');
    expect(useUi.getState().toast).toBe('Creado flujo-2.oak');
    expect(useUi.getState().notice).toEqual({ title: 'Conversión a .oak: no se conservó todo', items: ['estilos de clase', 'subgrafo vacío'] });
  });

  it('con detección automática no envía nombre de origen y respeta el formato JSON', async () => {
    useUi.setState({ newFormat: 'json' });
    const calls = server([], () => ({ text: '{}\n', losses: [], from: 'd2' }));
    const { user, onClose, text, name } = renderDialog();
    await user.click(text);
    await user.paste('a -> b');
    await user.type(name, 'red');
    await user.click(screen.getByRole('button', { name: 'Importar' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(convertMock).toHaveBeenCalledWith('a -> b', 'json', undefined);
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ file: 'red.json', text: '{}\n', create: true });
    expect(useUi.getState().notice).toBeUndefined();
  });

  it('muestra el error 422 de la conversión y no escribe nada', async () => {
    const calls = server([], () => {
      throw new ApiError(422, 'Línea 1: sintaxis Mermaid no reconocida');
    });
    const { user, onClose, text, name } = renderDialog();
    await user.click(text);
    await user.paste('???');
    await user.type(name, 'roto');
    await user.click(screen.getByRole('button', { name: 'Importar' }));

    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Línea 1: sintaxis Mermaid no reconocida'));
    expect(onClose).not.toHaveBeenCalled();
    expect(convertMock).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([]);
  });

  it('muestra el mensaje de sin conexión cuando la conversión no tiene red', async () => {
    server([], () => Promise.reject(new Error(NETWORK_ERROR)));
    const { user, onClose, text, name, source } = renderDialog();
    await user.click(text);
    await user.paste(MERMAID);
    await user.type(name, 'flujo');
    await user.selectOptions(source, 'mermaid');
    await user.click(screen.getByRole('button', { name: 'Importar' }));

    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(NETWORK_ERROR));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('al elegir un archivo completa texto, nombre y formato de origen', async () => {
    server([], () => ({ text: '', losses: [], from: 'mermaid' }));
    const { user, text, name, source, file } = renderDialog();
    await user.upload(file, new File([MERMAID], 'diagrama.mmd', { type: 'text/plain' }));

    await waitFor(() => expect(text.value).toBe(MERMAID));
    expect(name.value).toBe('diagrama');
    expect(source.value).toBe('mermaid');
    expect(source.selectedOptions[0]?.textContent).toBe('Mermaid (.mmd)');
  });

  it('acepta archivos .excalidraw y los envía con su extensión', async () => {
    const scene = '{"type":"excalidraw","version":2,"elements":[]}';
    server([], () => ({ text: 'flow\n', losses: [], from: 'json' }));
    const { user, onClose, text, name, source, file } = renderDialog();
    expect(file.accept.split(',')).toContain('.excalidraw');
    await user.upload(file, new File([scene], 'boceto.excalidraw', { type: 'application/json' }));

    await waitFor(() => expect(text.value).toBe(scene));
    expect(name.value).toBe('boceto');
    expect(source.value).toBe('excalidraw');
    expect(source.selectedOptions[0]?.textContent).toBe('Excalidraw (.excalidraw)');
    await user.click(screen.getByRole('button', { name: 'Importar' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(convertMock).toHaveBeenCalledWith(scene, 'oak', 'boceto.excalidraw');
  });

  it('reconoce también los archivos .excalidraw.json', async () => {
    server([], () => ({ text: '', losses: [], from: 'json' }));
    const { user, name, source, file } = renderDialog();
    await user.upload(file, new File(['{}'], 'plano.excalidraw.json', { type: 'application/json' }));

    await waitFor(() => expect(source.value).toBe('excalidraw'));
    expect(name.value).toBe('plano');
  });

  it('Importar queda deshabilitado sin texto o sin nombre', async () => {
    server([], () => ({ text: '', losses: [], from: 'json' }));
    const { user, text, name } = renderDialog();
    const submit = screen.getByRole('button', { name: 'Importar' });
    expect(submit).toHaveProperty('disabled', true);
    await user.click(text);
    await user.paste('graph TD');
    expect(submit).toHaveProperty('disabled', true);
    await user.type(name, 'x');
    expect(submit).toHaveProperty('disabled', false);
  });
});
