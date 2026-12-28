// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { useUi } from '../../store/ui';
import { useWorkspace } from '../../store/workspace';
import { json, liveFile, setupDom, stubFetch, type FetchCall } from '../../test/setup-dom';
import { DatabaseImportDialog } from './DatabaseImportDialog';

setupDom();

const CONNECTION_URL = ['postgres', '://', 'ana', ':', 's3creta', '@', 'db.local:5432', '/tienda'].join('');
const HINT_POSTGRES = ['postgres', '://', 'usuario', ':', 'clave', '@', 'host:5432/base'].join('');
const SCHEMA_TEXT = JSON.stringify({ type: 'er', entities: [], relationships: [] });

function storageText(): string {
  const values: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key) values.push(key, localStorage.getItem(key) ?? '');
  }
  for (let i = 0; i < sessionStorage.length; i++) {
    const key = sessionStorage.key(i);
    if (key) values.push(key, sessionStorage.getItem(key) ?? '');
  }
  return values.join('\n');
}

function server(discover: (body: unknown) => Response, existing: readonly string[] = []): FetchCall[] {
  const disk = new Map<string, string>(existing.map((path) => [path, '{}']));
  return stubFetch(({ url, method, body }) => {
    if (url === '/api/discover-db' && method === 'POST') return discover(body);
    if (url === '/api/source' && method === 'PUT') {
      if (typeof body === 'object' && body !== null && 'file' in body && 'text' in body && typeof body.file === 'string' && typeof body.text === 'string') {
        if ('create' in body && body.create === true && disk.has(body.file)) return json({ error: `Ya existe ${body.file}.` }, 409);
        disk.set(body.file, body.text);
      }
      return new Response(null, { status: 204 });
    }
    if (url.startsWith('/api/source?file=')) {
      const text = disk.get(decodeURIComponent(url.slice('/api/source?file='.length)));
      return text === undefined ? new Response('No existe', { status: 404 }) : new Response(text);
    }
    if (url === '/api/files') return json({ dir: 'specs', files: [...disk.keys()].map((path) => liveFile(path, 'er', 'json')) });
    return new Response('inesperado', { status: 500 });
  });
}

function renderDialog(onClose = vi.fn()) {
  const user = userEvent.setup();
  render(<DatabaseImportDialog open onClose={onClose} />);
  return {
    user,
    onClose,
    motor: screen.getByLabelText<HTMLSelectElement>('Motor'),
    button: screen.getByRole('button', { name: 'Leer esquema' }),
  };
}

describe('DatabaseImportDialog', () => {
  it('muestra los cinco motores y cambia los campos según el motor', async () => {
    server(() => json({ text: SCHEMA_TEXT, name: 'x', dialect: 'postgres', warnings: [] }));
    const { user, motor } = renderDialog();
    expect(within(motor).getAllByRole('option').map((option) => option.textContent)).toEqual(['PostgreSQL', 'MySQL', 'MariaDB', 'SQLite', 'SQL Server']);
    expect(motor.value).toBe('postgres');

    const url = screen.getByLabelText<HTMLInputElement>('URL de conexión');
    expect(url.type).toBe('password');
    expect(url.autocomplete).toBe('off');
    expect(screen.getByText(HINT_POSTGRES)).toBeTruthy();
    expect(screen.queryByLabelText('Ruta de la base de datos SQLite')).toBeNull();

    await user.selectOptions(motor, 'sqlite');
    expect(screen.queryByLabelText('URL de conexión')).toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>('Ruta de la base de datos SQLite').type).toBe('text');

    await user.selectOptions(motor, 'mysql');
    expect(screen.getByLabelText<HTMLInputElement>('URL de conexión').type).toBe('password');
    expect(screen.getByText(['mysql', '://', 'usuario', ':', 'clave', '@', 'host:5432/base'].join(''))).toBeTruthy();
  });

  it('envía la URL, esquemas y tablas, crea <nombre>.json y muestra las advertencias', async () => {
    const calls = server((body) =>
      body !== null && typeof body === 'object' && 'url' in body
        ? json({ text: SCHEMA_TEXT, name: 'tienda', dialect: 'postgres', warnings: ['Tabla sin relaciones'] })
        : json({ error: 'Falta la URL' }, 400),
    );
    const { user, onClose, button } = renderDialog();
    const url = screen.getByLabelText<HTMLInputElement>('URL de conexión');
    await user.type(url, CONNECTION_URL);
    await user.type(screen.getByLabelText('Esquemas (opcional, separados por coma)'), ' public, ventas , ');
    await user.type(screen.getByLabelText('Tablas (opcional, separadas por coma)'), 'pedidos, clientes');
    await user.click(button);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const discover = calls.find((call) => call.url === '/api/discover-db');
    expect(discover).toEqual({
      url: '/api/discover-db',
      method: 'POST',
      body: { dialect: 'postgres', url: CONNECTION_URL, schemas: ['public', 'ventas'], tables: ['pedidos', 'clientes'] },
    });
    expect(calls.find((call) => call.method === 'PUT' && call.url === '/api/source')?.body).toEqual({ file: 'tienda.json', text: SCHEMA_TEXT, create: true });
    expect(useWorkspace.getState().current).toBe('tienda.json');
    expect(useUi.getState().toast).toBe('Creado tienda.json');
    expect(useUi.getState().notice).toEqual({ title: 'Advertencias al leer el esquema', items: ['Tabla sin relaciones'] });
    expect(url.value).toBe('');
    expect(storageText()).not.toContain(CONNECTION_URL);
    expect(storageText()).not.toContain('s3creta');
  });

  it('para SQLite envía sqlitePath y no url', async () => {
    const calls = server(() => json({ text: SCHEMA_TEXT, name: 'local', dialect: 'sqlite', warnings: [] }));
    const { user, onClose, motor } = renderDialog();
    await user.selectOptions(motor, 'sqlite');
    await user.type(screen.getByLabelText('Ruta de la base de datos SQLite'), 'C:\\datos\\local.db');
    await user.click(screen.getByRole('button', { name: 'Leer esquema' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(calls.find((call) => call.url === '/api/discover-db')?.body).toEqual({ dialect: 'sqlite', sqlitePath: 'C:\\datos\\local.db' });
    expect(calls.find((call) => call.method === 'PUT' && call.url === '/api/source')?.body).toEqual({ file: 'local.json', text: SCHEMA_TEXT, create: true });
    expect(useUi.getState().notice).toBeUndefined();
  });

  it('muestra el error en línea sin repetir la URL y no escribe archivos', async () => {
    const calls = server(() => json({ error: `No se pudo conectar a ${CONNECTION_URL} con s3creta` }, 400));
    const { user, onClose } = renderDialog();
    await user.type(screen.getByLabelText('URL de conexión'), CONNECTION_URL);
    await user.click(screen.getByRole('button', { name: 'Leer esquema' }));

    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('No se pudo conectar a *** con ***'));
    expect(screen.getByRole('alert').textContent).not.toContain(CONNECTION_URL);
    expect(screen.getByRole('alert').textContent).not.toContain('s3creta');
    expect(onClose).not.toHaveBeenCalled();
    expect(calls.some((call) => call.method === 'PUT')).toBe(false);
    expect(screen.getByRole('button', { name: 'Leer esquema' })).toHaveProperty('disabled', false);
  });

  it('sends full only while its box is on, and clears it on close', async () => {
    const calls = server(() => json({ error: 'refused' }, 400));
    const { user, button } = renderDialog();
    const box = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Dibujar también índices, vistas y procedimientos almacenados' });
    expect(box.checked).toBe(false);
    await user.type(screen.getByLabelText('URL de conexión'), CONNECTION_URL);
    await user.click(box);
    await user.click(button);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('refused'));
    await user.click(box);
    await user.click(button);
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls.map((call) => call.body)).toEqual([
      { dialect: 'postgres', url: CONNECTION_URL, full: true },
      { dialect: 'postgres', url: CONNECTION_URL },
    ]);
    await user.click(box);
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(box.checked).toBe(false);
  });

  it('valida el campo obligatorio, limpia la URL al cerrar y no la guarda', async () => {
    const calls = server(() => json({ text: SCHEMA_TEXT, name: 'x', dialect: 'postgres', warnings: [] }));
    const { user, onClose } = renderDialog();
    await user.click(screen.getByRole('button', { name: 'Leer esquema' }));
    expect(screen.getByRole('alert').textContent).toBe('Escribe la URL de conexión.');
    expect(calls).toHaveLength(0);

    const url = screen.getByLabelText<HTMLInputElement>('URL de conexión');
    await user.type(url, CONNECTION_URL);
    expect(storageText()).not.toContain(CONNECTION_URL);
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onClose).toHaveBeenCalled();
    expect(url.value).toBe('');
    expect(storageText()).not.toContain('s3creta');
  });
});
