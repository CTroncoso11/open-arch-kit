// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import type { PackageCopy } from 'oak-format/engine/model/four/types.js';
import type { CloudDoc } from '../../api/cloud';
import type { PackageSummary } from '../../api/packages';
import { useUi } from '../../store/ui';
import { useCloud } from '../cloud/state';
import { json, notFound, setupDom, stubFetch, type FetchCall } from '../../test/setup-dom';
import { PublishDialog, type PackageRemix, type PackageStart } from './PublishDialog';
import { readPack } from 'oak-format/engine/model/four/pack.js';

setupDom();

const ANA = { id: 'u1', name: 'Ana', kind: 'google' as const };
const DOC: CloudDoc = { id: 'd1', title: 'Pedidos', format: 'json', kind: 'flow', updatedAt: '2026-12-28T10:00:00Z', expiresAt: null, role: 'owner' };
const CONTENT = {
  type: 'flow',
  format: 4,
  colors: { brand: '#c33c00' },
  styles: { '.child': { order: 1, fill: 'brand', class: 'base' }, '.base': { order: 2, fill: '#000000' } },
  nodes: [{ id: 'a', label: 'A' }],
  edges: [],
};

const START: PackageStart = { content: CONTENT, picks: { styles: ['.child'] }, name: 'brand', title: 'Marca', license: 'MIT' };

const summaryOf = (owner: string, name: string, overrides: Partial<PackageSummary> = {}): PackageSummary => ({
  owner,
  name,
  title: 'Brand',
  description: 'Un look',
  author: 'ana',
  license: 'CC-BY-4.0',
  level: 'public',
  kinds: ['styles'],
  version: 1,
  likes: 0,
  uses: 0,
  liked: false,
  favourite: false,
  mine: true,
  official: false,
  available: true,
  updatedAt: '2026-12-28T10:00:00Z',
  ...overrides,
});

const versionOf = (owner: string, name: string, version: number) => ({
  package: summaryOf(owner, name, { version }),
  version,
  latest: version,
  text: `package ${owner}/${name} ${version}\n`,
  notes: '',
  createdAt: '2026-12-28T10:00:00Z',
  basedOn: null,
  hidden: null,
});

const bodyText = (body: unknown): string => (typeof body === 'object' && body !== null && 'text' in body && typeof body.text === 'string' ? body.text : '');

function server(options: { owner?: string | null; latest?: number } = {}): FetchCall[] {
  return stubFetch(({ url, method, body }) => {
    if (url === '/api/cloud/packages-owner' && method === 'GET') return json({ owner: options.owner ?? null });
    if (url === '/api/cloud/packages-owner' && method === 'PUT') {
      const parsed = typeof body === 'object' && body !== null && 'owner' in body && typeof body.owner === 'string' ? body.owner : options.owner ?? 'ana';
      return json({ owner: parsed });
    }
    if (url === '/api/cloud/docs' && method === 'GET') return json([DOC]);
    if (url === '/api/cloud/docs/d1/export?format=json' && method === 'GET') return json(CONTENT);
    if (url === '/api/cloud/packages/ana/brand' && method === 'GET') return options.latest === undefined ? json({ message: 'No existe' }, 404) : json(versionOf('ana', 'brand', options.latest));
    if (url === '/api/cloud/packages/ana/mybrand' && method === 'GET') return json({ message: 'No existe' }, 404);
    if (url === '/api/cloud/packages' && method === 'POST') {
      const text = typeof body === 'object' && body !== null && 'text' in body && typeof body.text === 'string' ? body.text : '';
      const pack = readPack(text);
      if (!('pack' in pack)) return json({ error: 'bad pack' }, 400);
      return json(versionOf(pack.pack.name.split('/')[0] ?? 'ana', pack.pack.name.split('/')[1] ?? 'brand', pack.pack.copy.version));
    }
    return notFound();
  });
}

beforeEach(() => {
  useUi.setState({ toast: undefined });
  useCloud.setState({ user: ANA, docs: [], listed: false, listError: '', current: undefined, teams: [], space: null });
});

describe('PublishDialog', () => {
  it('publishes what was chosen in the open diagram, without asking for a diagram or giving the name of the account', async () => {
    const user = userEvent.setup();
    const calls = stubFetch(({ url, method }) => {
      if (url === '/api/cloud/packages-owner') return json({ owner: 'acme' });
      if (method === 'POST') return json(versionOf('acme', 'brand', 1));
      return notFound();
    });
    render(<PublishDialog open onClose={() => undefined} start={START} />);
    expect(screen.queryByLabelText('Diagrama')).toBeNull();
    const submit = screen.getByRole<HTMLButtonElement>('button', { name: 'Publicar' });
    await user.click(screen.getByLabelText('Tengo el derecho de compartir esto.'));
    await waitFor(() => expect(submit.disabled).toBe(false));
    await user.click(submit);
    await waitFor(() => expect(calls.some(({ method }) => method === 'POST')).toBe(true));
    const parsed = readPack(bodyText(calls.find(({ method }) => method === 'POST')?.body));
    if ('errors' in parsed) throw new Error(parsed.errors.join('; '));
    expect(parsed.pack).toMatchObject({ name: 'acme/brand', copy: { author: 'acme', title: 'Marca', license: 'MIT' } });
    expect(Object.keys(parsed.pack.copy.styles ?? {}).sort()).toEqual(['.base', '.child']);
    expect(calls.map(({ url }) => url)).not.toContain('/api/cloud/docs');
  });

  it('asks the owner the first time, packs what is ticked and shows what it needs alone', async () => {
    const calls = server();
    const user = userEvent.setup();
    render(<PublishDialog open onClose={() => undefined} />);
    expect(await screen.findByText('Es la primera parte del nombre de todos tus paquetes y no se puede cambiar después.')).toBeTruthy();
    const ownerInput = screen.getByLabelText('Nombre de dueño');
    await user.type(ownerInput, 'ana');
    const docSelect = await screen.findByLabelText('Diagrama');
    await user.selectOptions(docSelect, 'd1');
    const child = await screen.findByLabelText('.child');
    expect(screen.getByLabelText<HTMLInputElement>('.base').checked).toBe(false);
    await user.click(child);
    expect(await screen.findByText('Se agrega solo: Colores: brand, Estilos: .base.')).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('.base').checked).toBe(false);
    const title = screen.getByLabelText<HTMLInputElement>('Título');
    await waitFor(() => expect(title.value).toBe('Pedidos'));
    await user.type(screen.getByLabelText('Nombre del paquete'), 'brand');
    await user.type(screen.getByLabelText('Descripción'), 'Un look');
    await user.selectOptions(screen.getByLabelText('Licencia'), 'MIT');
    await user.click(screen.getByLabelText('Tengo el derecho de compartir esto.'));
    const version = screen.getByLabelText<HTMLInputElement>('Versión');
    await waitFor(() => expect(version.value).toBe('1'));
    const publish = screen.getByRole('button', { name: 'Publicar' });
    await waitFor(() => expect(publish.hasAttribute('disabled')).toBe(false));
    await user.click(publish);
    await waitFor(() => expect(calls.some((call) => call.method === 'POST' && call.url === '/api/cloud/packages')).toBe(true));
    expect(calls.find((call) => call.method === 'PUT' && call.url === '/api/cloud/packages-owner')?.body).toEqual({ owner: 'ana' });
    const post = calls.find((call) => call.method === 'POST' && call.url === '/api/cloud/packages')?.body;
    expect(post).toMatchObject({ description: 'Un look', notes: '', level: 'public', rights: true });
    const parsed = readPack(bodyText(post));
    expect('pack' in parsed && parsed.pack.name).toBe('ana/brand');
    if ('pack' in parsed) {
      expect(parsed.pack.copy).toMatchObject({ version: 1, order: 1, title: 'Pedidos', author: 'ana', license: 'MIT' });
      expect(Object.keys(parsed.pack.copy.styles ?? {}).sort()).toEqual(['.base', '.child']);
      expect(parsed.pack.copy.hash).toBeDefined();
    }
    expect(location.hash).toBe('#/p/ana/brand');
    expect(useUi.getState().toast).toBe('Paquete ana/brand publicado.');
  });

  it('does not claim the owner name again when publishing is tried once more', async () => {
    const calls = stubFetch(({ url, method }) => {
      if (url === '/api/cloud/packages-owner') return json({ owner: method === 'PUT' ? 'ana' : null });
      if (url === '/api/cloud/packages' && method === 'POST') return json({ message: 'Límite diario' }, 403);
      return json({ message: 'No existe' }, 404);
    });
    const user = userEvent.setup();
    const remix: PackageRemix = { summary: summaryOf('oak', 'brand'), copy: { version: 1, order: 1, styles: { '.soft': { order: 1, fill: '#ffffff' } } } };
    render(<PublishDialog open onClose={() => undefined} remix={remix} />);
    await screen.findByText(/Es la primera parte del nombre/);
    await user.type(screen.getByLabelText('Nombre de dueño'), 'ana');
    await user.type(screen.getByLabelText('Nombre del paquete'), 'mybrand');
    await user.click(screen.getByLabelText('Tengo el derecho de compartir esto.'));
    const publish = screen.getByRole('button', { name: 'Publicar' });
    await waitFor(() => expect(publish.hasAttribute('disabled')).toBe(false));
    await user.click(publish);
    expect(await screen.findByText(/Límite diario/)).toBeTruthy();
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>('Nombre de dueño').readOnly).toBe(true));
    await waitFor(() => expect(publish.hasAttribute('disabled')).toBe(false));
    await user.click(publish);
    await waitFor(() => expect(calls.filter((call) => call.method === 'POST')).toHaveLength(2));
    expect(calls.filter((call) => call.method === 'PUT')).toHaveLength(1);
  });

  it('keeps the licence of a share-alike package in my version', async () => {
    server({ owner: 'ana' });
    const source = summaryOf('oak', 'brand', { license: 'CC-BY-SA-4.0' });
    render(<PublishDialog open onClose={() => undefined} remix={{ summary: source, copy: { version: 1, order: 1 } }} />);
    const licence = (await screen.findByLabelText('Licencia')) as HTMLSelectElement;
    expect([...licence.options].map((option) => option.value)).toEqual(['CC-BY-SA-4.0']);
  });

  it('uses the fixed next version of an existing package and a saved owner', async () => {
    server({ owner: 'ana', latest: 2 });
    const user = userEvent.setup();
    render(<PublishDialog open onClose={() => undefined} />);
    const owner = await screen.findByLabelText<HTMLInputElement>('Nombre de dueño');
    expect(owner.readOnly).toBe(true);
    await waitFor(() => expect(owner.value).toBe('ana'));
    expect(screen.getByText('Dueño guardado: no se puede cambiar.')).toBeTruthy();
    await user.type(screen.getByLabelText('Nombre del paquete'), 'brand');
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>('Versión').value).toBe('3'));
    expect(screen.getByText('Será la versión 3. El número va solo.')).toBeTruthy();
  });

  it('makes my version of another package, keeping its credit and licence rules', async () => {
    const calls = server({ owner: 'ana' });
    const source: PackageSummary = summaryOf('oak', 'brand', { version: 2, title: 'Brand', description: 'Un look', license: 'CC-BY-4.0' });
    const copy: PackageCopy = { version: 2, order: 1, title: 'Brand', author: 'Oak', license: 'CC-BY-4.0', styles: { '.soft': { order: 1, fill: '#ffffff' } } };
    const remix: PackageRemix = { summary: source, copy };
    const user = userEvent.setup();
    render(<PublishDialog open onClose={() => undefined} remix={remix} />);
    expect(await screen.findByRole('heading', { name: 'Hacer mi versión de oak/brand' })).toBeTruthy();
    expect(screen.getByText('Se guarda el crédito de oak/brand como paquete de origen.')).toBeTruthy();
    expect(screen.queryByLabelText('Diagrama')).toBeNull();
    await user.type(screen.getByLabelText('Nombre del paquete'), 'mybrand');
    await user.click(screen.getByLabelText('Tengo el derecho de compartir esto.'));
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>('Versión').value).toBe('1'));
    const publish = screen.getByRole('button', { name: 'Publicar' });
    await waitFor(() => expect(publish.hasAttribute('disabled')).toBe(false));
    await user.click(publish);
    await waitFor(() => expect(calls.some((call) => call.method === 'POST' && call.url === '/api/cloud/packages')).toBe(true));
    const post = calls.find((call) => call.method === 'POST' && call.url === '/api/cloud/packages')?.body;
    expect(post).toMatchObject({ basedOn: 'oak/brand', description: 'Un look', rights: true });
    const parsed = readPack(bodyText(post));
    if ('pack' in parsed) {
      expect(parsed.pack.name).toBe('ana/mybrand');
      expect(parsed.pack.copy).toMatchObject({ version: 1, title: 'Brand', author: 'ana', license: 'CC-BY-4.0' });
      expect(parsed.pack.copy.styles).toEqual({ '.soft': { order: 1, fill: '#ffffff' } });
    } else {
      throw new Error('missing pack');
    }
    expect(location.hash).toBe('#/p/ana/mybrand');
  });

  it('says the first thing that is missing, from top to bottom', async () => {
    server({ owner: 'ana' });
    const user = userEvent.setup();
    render(<PublishDialog open onClose={() => undefined} />);
    expect(await screen.findByText('Falta elegir un diagrama.')).toBeTruthy();
    await user.selectOptions(await screen.findByLabelText('Diagrama'), 'd1');
    expect(await screen.findByText('Falta marcar qué va en el paquete.')).toBeTruthy();
    await user.click(screen.getByLabelText('.base'));
    expect(screen.getByText('Falta un nombre de paquete válido.')).toBeTruthy();
    await user.type(screen.getByLabelText('Nombre del paquete'), 'brand');
    expect(screen.getByText('Falta confirmar que tienes el derecho de compartirlo.')).toBeTruthy();
    await user.click(screen.getByLabelText('Tengo el derecho de compartir esto.'));
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Publicar' }).disabled).toBe(false));
    expect(screen.queryByText(/^Falta /)).toBeNull();
  });

  it('will not publish before the rights are ticked or a package name is valid', async () => {
    server({ owner: 'ana' });
    const user = userEvent.setup();
    render(<PublishDialog open onClose={() => undefined} />);
    await screen.findByLabelText('Nombre de dueño');
    await user.type(screen.getByLabelText('Nombre del paquete'), 'BAD NAME');
    expect(await screen.findByText('Usa de 2 a 40 letras minúsculas, números o guiones, empezando con una letra.')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Publicar' }).disabled).toBe(true);
  });
});
