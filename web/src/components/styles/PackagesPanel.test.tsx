// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readPack } from 'oak-format/engine/model/four/pack.js';
import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { usesOfPackage } from '../../../../src/model/look/packages.ts';
import { useDoc } from '../../store/doc';
import { useUi } from '../../store/ui';
import { useMode } from '../../sync/mode';
import { json, notFound, setupDom, stubFetch, type FetchCall } from '../../test/setup-dom';
import { docNow, openPartDoc } from '../inspector/parts/test-utils';
import { packText, withBrand } from './pack-fixture';
import { packageChanges, packagesIn } from './package-parts';
import { PackagesPanel } from './PackagesPanel';

vi.mock('../../../../src/model/look/packages.ts', { spy: true });
setupDom();

const saveBlob = vi.hoisted(() => vi.fn<(blob: Blob, name: string) => void>());
vi.mock('../../export/actions', () => ({ saveBlob }));

const FLOW: JsonObject = { type: 'flow', nodes: [{ id: 'a', label: 'A', class: 'big' }, { id: 'b', label: 'B' }], edges: [] };
const summary = (name = 'brand', available = true): JsonObject => ({
  owner: 'acme', name, title: available ? 'Marca Acme' : '', description: '', license: 'CC-BY-4.0', level: 'public', author: 'Acme', kinds: [], version: 2, likes: 0, uses: 0, liked: false, favourite: true, mine: false, official: false, available, updatedAt: '2026-12-28T00:00:00.000Z',
});
const steps = (): number => useDoc.getState().past.length;
const brand = (): unknown => getAt(docNow(), 'packages')?.valueOf();
const version = (): number | undefined => packagesIn(docNow())['acme/brand']?.version;
const choose = async (text: string): Promise<void> => {
  const file = new File([text], 'marca.oakpack');
  file.text ??= () => Promise.resolve(text);
  fireEvent.change(screen.getByLabelText('Desde un archivo .oakpack', { selector: 'input' }), { target: { files: [file] } });
  await waitFor(() => expect(useUi.getState().toast).toBeTruthy());
};

function open(doc: JsonObject, answer?: (call: FetchCall) => Response): FetchCall[] {
  openPartDoc(doc, 'flow');
  if (answer) useMode.setState({ mode: 'local' });
  const calls = stubFetch(answer ?? notFound);
  render(<PackagesPanel />);
  return calls;
}

beforeEach(() => {
  saveBlob.mockReset();
  vi.mocked(usesOfPackage).mockClear();
});
afterEach(() => useMode.setState({ mode: undefined }));

describe('the packages of the file', () => {
  it('looks for the uses of a package only to take it out', async () => {
    open(withBrand(FLOW));
    expect(usesOfPackage).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Eliminar acme/brand' }));
    expect(usesOfPackage).toHaveBeenCalled();
  });

  it('puts the one of a file in one step, and a newer file takes its place', async () => {
    open(FLOW);
    await choose(packText());
    expect(version()).toBe(1);
    expect(steps()).toBe(1);
    await choose(packText(2));
    expect(version()).toBe(2);
    expect(Object.keys(brand() as object)).toEqual(['acme/brand']);
    act(() => useDoc.getState().undo());
    expect(version()).toBe(1);
  });

  it('says why a file is not a package and changes nothing', async () => {
    open(FLOW);
    await choose('esto no es un paquete');
    expect(useUi.getState().toast).toMatch(/^Eso no es un paquete/);
    expect(steps()).toBe(0);
  });

  it('writes nothing in another document that was opened while the file was read, and says when a file cannot be read', async () => {
    open(FLOW);
    const slow = new File([packText()], 'marca.oakpack');
    let give: (text: string) => void = () => undefined;
    slow.text = () => new Promise((done) => (give = done));
    const input = screen.getByLabelText('Desde un archivo .oakpack', { selector: 'input' });
    fireEvent.change(input, { target: { files: [slow] } });
    act(() => useDoc.setState({ file: 'other.json' }));
    await act(async () => give(packText()));
    expect(useUi.getState().toast).toMatch(/^Se abrió otro diagrama/);
    expect(steps()).toBe(0);
    slow.text = () => Promise.reject(new Error('gone'));
    fireEvent.change(input, { target: { files: [slow] } });
    await waitFor(() => expect(useUi.getState().toast).toContain('gone'));
  });

  it('shows what it holds and asks before it goes, with how many pieces lose their look', async () => {
    open(withBrand(FLOW));
    const row = within(screen.getByRole('list', { name: 'Lista de paquetes' })).getAllByRole('listitem')[0];
    expect(row?.textContent).toContain('Marca Acme');
    expect(row?.textContent).toContain('versión 1');
    expect(row?.textContent).toContain('hop');
    const remove = screen.getByRole('button', { name: 'Eliminar acme/brand' });
    await userEvent.click(remove);
    expect(screen.getByText(/1 pieza pierde su aspecto/)).toBeTruthy();
    await userEvent.keyboard('{Escape}');
    expect(document.activeElement).toBe(remove);
    await userEvent.click(remove);
    await userEvent.click(screen.getByRole('button', { name: 'Eliminar el paquete' }));
    expect(version()).toBeUndefined();
    expect(steps()).toBe(1);
  });

  it('without the server of the community it offers only what works', () => {
    const calls = open(withBrand(FLOW));
    expect(calls).toEqual([]);
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Desde mis favoritos' })).toBeNull();
  });
});

describe('the packages of the community', () => {
  const published = (n: number, change?: JsonObject): Response => json({ package: summary(), text: packText(n, change), version: n, latest: n, notes: '', createdAt: '2026-12-28T00:00:00.000Z', basedOn: null, hidden: null });

  it('says what a new version changes, and updating takes the notice away', async () => {
    open(withBrand(FLOW), () => published(2, { colors: { sea: '#445566', sand: '#ffeecc' } }));
    const group = await screen.findByRole('group', { name: 'Hay una versión nueva: la 2.' });
    expect(group.textContent).toMatch(/Trae.*sand/);
    expect(group.textContent).toMatch(/Cambia.*sea/);
    await userEvent.click(within(group).getByRole('button'));
    expect(version()).toBe(2);
    expect(steps()).toBe(1);
    expect(screen.queryByRole('group', { name: /versión nueva/ })).toBeNull();
  });

  it('is silent about a package that nobody published', async () => {
    const calls = open(withBrand(FLOW), notFound);
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(screen.queryByText(/No se pudo saber/)).toBeNull();
  });

  it('puts the original back over one that was changed by hand', async () => {
    const changed = withBrand(FLOW);
    const packs = changed.packages;
    const copy = isObject(packs) ? packs['acme/brand'] : undefined;
    if (!isObject(copy)) throw new Error('sin paquete');
    open({ ...changed, packages: { 'acme/brand': { ...copy, colors: { sea: '#999999' } } } }, () => published(1));
    expect(screen.getByText('Cambiado a mano')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Volver al original' }));
    await waitFor(() => expect(screen.queryByText('Cambiado a mano')).toBeNull());
    expect(packagesIn(docNow())['acme/brand']?.colors).toEqual({ sea: '#112233' });
  });

  it('brings a favourite and counts the use; one that is gone only says its name', async () => {
    const calls = open(FLOW, ({ url }) => (url.includes('/use') ? new Response(null, { status: 204 }) : url.includes('list=favourites') ? json({ items: [summary(), summary('vieja', false)], cursor: null }) : published(1)));
    await userEvent.click(screen.getByRole('button', { name: 'Desde mis favoritos' }));
    expect(await screen.findByText('ya no está')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Usar Marca Acme' }));
    await waitFor(() => expect(version()).toBe(1));
    await waitFor(() => expect(calls.some(({ url, method }) => method === 'POST' && url.includes('/use'))).toBe(true));
  });
});

describe('saving what the file has as a package', () => {
  const OWN: JsonObject = { ...FLOW, format: 4, colors: { mar: '#112233' }, styles: { '.big': { order: 1, fill: 'mar' }, '.otra': { order: 2, bold: true } } };

  it('downloads the chosen definitions with what they need', async () => {
    open(OWN);
    await userEvent.click(screen.getByRole('button', { name: 'Guardar como paquete' }));
    const name = screen.getByLabelText('Nombre del paquete');
    expect(document.activeElement).toBe(name);
    await userEvent.type(name, 'Mal Nombre');
    await userEvent.click(screen.getByRole('button', { name: 'Descargar' }));
    expect(screen.getByRole('alert').textContent).toMatch(/dueno\/nombre/);
    await userEvent.clear(name);
    await userEvent.type(name, 'yo/marca');
    await userEvent.click(screen.getByLabelText('mar'));
    await userEvent.click(screen.getByLabelText('.otra'));
    await userEvent.click(screen.getByRole('button', { name: 'Descargar' }));
    const [blob, file] = saveBlob.mock.calls[0] ?? [];
    expect(file).toBe('yo-marca-1.oakpack');
    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(blob ?? new Blob());
    });
    const read = readPack(text);
    if ('errors' in read) throw new Error(read.errors.join());
    expect(Object.keys(read.pack.copy.styles ?? {})).toEqual(['.big']);
    expect(read.pack.copy.colors).toEqual({ mar: '#112233' });
    expect(steps()).toBe(0);
  });

  it('needs something to save, and closing gives the keyboard back', async () => {
    open(OWN);
    const door = screen.getByRole('button', { name: 'Guardar como paquete' });
    await userEvent.click(door);
    await userEvent.type(screen.getByLabelText('Nombre del paquete'), 'yo/marca');
    for (const label of ['mar', '.big', '.otra']) await userEvent.click(screen.getByLabelText(label));
    await userEvent.keyboard('{Enter}');
    await userEvent.click(screen.getByRole('button', { name: 'Descargar' }));
    expect(screen.getByRole('alert').textContent).toBe('Marca al menos una cosa.');
    await userEvent.keyboard('{Escape}');
    expect(document.activeElement).toBe(door);
  });
});

it('the changes between two copies are said by kind', () => {
  const [now] = Object.values(packagesIn(withBrand({}, 1)));
  const [next] = Object.values(packagesIn(withBrand({}, 2, { colors: { sand: '#ffeecc' } })));
  if (!now || !next) throw new Error('sin paquete');
  expect(packageChanges(now, next)).toEqual({ added: [{ kind: 'colors', names: ['sand'] }], removed: [{ kind: 'colors', names: ['sea'] }], changed: [] });
});
