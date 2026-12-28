// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { useDoc } from '../../store/doc';
import { useIcons } from '../../store/icons';
import { useWorkspace } from '../../store/workspace';
import { EMPTY_VOCAB, setupDom } from '../../test/setup-dom';
import { Inspector } from '../inspector/Inspector';
import { docNow, openPartDoc } from '../inspector/parts/test-utils';
import { BOX_SVG, DOT_SVG, svgFile } from './test-files';

setupDom();

const FLOW: JsonObject = { type: 'flow', format: 2, icons: { caja: BOX_SVG }, nodes: [{ id: 'a', label: 'A' }], edges: [] };

function open(doc: JsonObject): void {
  openPartDoc(doc, 'flow', ['a']);
  useWorkspace.setState({ vocab: { ...EMPTY_VOCAB, icons: ['db', 'caja-fuerte'] } });
  render(<Inspector />);
}
const field = (): HTMLElement => screen.getByLabelText('Ícono');
const shown = async (): Promise<HTMLElement[]> => within(await screen.findByRole('listbox')).findAllByRole('option');
const options = async (): Promise<string[]> => (await shown()).map((o) => o.querySelector('.font-mono')?.textContent ?? '');

beforeEach(() => {
  useIcons.getState().setIconSource({
    manifest: async () => ({ libs: [] }),
    index: async () => ({ lib: 'aws4', version: 'v', rows: [] }),
    shard: async () => ({ lib: 'aws4', shard: 0, icons: {} }),
  });
});

describe('the icon of a box', () => {
  it('offers the icons of the file first, with their drawing', async () => {
    open(FLOW);
    await userEvent.click(field());
    expect(await options()).toEqual(['own:caja', 'db', 'caja-fuerte', 'si:']);
    expect((await shown())[0]?.querySelector('svg')).not.toBeNull();
  });

  it('is one of them with the keyboard alone', async () => {
    open(FLOW);
    await userEvent.type(field(), 'caj');
    expect(await options()).toEqual(['own:caja', 'caja-fuerte']);
    await userEvent.keyboard('{Enter}');
    expect(getAt(docNow(), 'nodes.0.icon')).toBe('own:caja');
  });

  it('is not written while its name is half typed', async () => {
    open({ ...FLOW, nodes: [{ id: 'a', label: 'A', icon: 'db' }] });
    await userEvent.clear(field());
    await userEvent.type(field(), 'own:ca');
    expect(getAt(docNow(), 'nodes.0.icon')).toBe('db');
    await userEvent.type(field(), 'ja');
    await userEvent.tab();
    expect(getAt(docNow(), 'nodes.0.icon')).toBe('own:caja');
  });

  it.each(['cart', 'own:otro'])('says that %s does not exist and keeps the one it had', async (name) => {
    open({ ...FLOW, nodes: [{ id: 'a', label: 'A', icon: 'db' }] });
    await userEvent.clear(field());
    await userEvent.type(field(), name);
    fireEvent.blur(field());
    expect((await screen.findByRole('alert')).textContent).toContain(`No existe el ícono «${name}»`);
    expect(docNow()).toMatchObject({ nodes: [{ icon: 'db' }] });
  });

  it('goes away with an empty field, and Esc leaves it as it was', async () => {
    open({ ...FLOW, nodes: [{ id: 'a', label: 'A', icon: 'db' }] });
    await userEvent.clear(field());
    await userEvent.keyboard('{Escape}{Escape}');
    expect(getAt(docNow(), 'nodes.0.icon')).toBe('db');
    await userEvent.clear(field());
    fireEvent.blur(field());
    expect(getAt(docNow(), 'nodes.0')).not.toHaveProperty('icon');
  });

  it('can be an .svg that goes into the file and into the box in one undo step', async () => {
    open(FLOW);
    await userEvent.upload(screen.getByLabelText('Usar un archivo .svg mío'), svgFile('Punto.svg', DOT_SVG));
    await waitFor(() => expect(getAt(docNow(), 'nodes.0.icon')).toBe('own:punto'));
    expect(getAt(docNow(), 'icons.punto')).toBe(DOT_SVG);
    expect(useDoc.getState().past).toHaveLength(1);
  });

  it('says why an .svg is refused and leaves the box as it was', async () => {
    open(FLOW);
    await userEvent.upload(screen.getByLabelText('Usar un archivo .svg mío'), svgFile('nota.svg', 'hola'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/^nota\.svg no se agregó: /);
    expect(docNow()).toEqual(FLOW);
  });
});
