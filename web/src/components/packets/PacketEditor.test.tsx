// @vitest-environment jsdom
import { act, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { TRAIL } from 'oak-format/engine/scene/packets.js';
import { currentFileDoc, useDoc } from '../../store/doc';
import { useUi } from '../../store/ui';
import { setupDom } from '../../test/setup-dom';
import { button, openDatum, openedNow, press, undoSteps, write } from '../data/editor-fixture';
import { docNow } from '../inspector/parts/test-utils';
import { BOX_SVG } from './test-files';

setupDom();

const FLOW: JsonObject = {
  type: 'flow',
  format: 2,
  colors: { marca: '#c33c00' },
  packets: { pedido: { label: 'Pedido', color: 'marca', icon: 'own:caja' }, recibo: { shape: 'diamond' }, libre: {}, 'paquete-2': {} },
  icons: { caja: BOX_SVG },
  nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }],
  edges: [{ from: 'a', to: 'b', carry: 'recibo' }],
  animate: { preset: 'scene', steps: [{ label: 'Sale', actions: [{ do: 'send', packet: 'pedido', path: ['a', 'b'] }] }] },
};
const PAGES: JsonObject = {
  type: 'pages',
  format: 2,
  packets: { doble: { color: 'red' } },
  icons: { caja: BOX_SVG },
  bodies: { pedido: { format: 'json', text: '{"id":1}' }, error: { format: 'json', text: '{}' } },
  pages: [{ id: 'uno', name: 'Uno', diagram: { type: 'flow', packets: { doble: { color: 'blue' } }, bodies: { solo: { format: 'json', text: '{}' }, pedido: { format: 'json', text: '{"de":"la hoja"}' } }, icons: { punto: BOX_SVG }, nodes: [{ id: 'a' }], edges: [] } }],
};

const open = (name: string, doc = FLOW): void => openDatum(doc, { kind: 'packet', name, level: 'file' });
const packet = (name: string) => getAt(docNow(), `packets.${name}`);
const stage = (name: string): HTMLElement => screen.getByRole('img', { name: `Así viaja ${name}` });

describe('a packet', () => {
  it('changes every property, and an empty field takes it out', async () => {
    open('libre');
    await press('Forma: hexágono');
    await userEvent.type(screen.getByLabelText('Texto'), 'Va');
    await userEvent.click(within(screen.getByRole('radiogroup', { name: 'Color' })).getByRole('radio', { name: 'marca' }));
    await userEvent.type(screen.getByLabelText('Tamaño'), '30{Enter}');
    await userEvent.click(screen.getByLabelText('Deja una estela'));
    expect(packet('libre')).toEqual({ shape: 'hexagon', label: 'Va', color: 'marca', size: 30, trail: true });
    expect(stage('libre').querySelectorAll('[data-trail]')).toHaveLength(TRAIL.length);
    await press('Forma: hexágono');
    await userEvent.clear(screen.getByLabelText('Texto'));
    await userEvent.click(screen.getByLabelText('Deja una estela'));
    expect(packet('libre')).toEqual({ color: 'marca', size: 30 });
    expect(stage('libre').querySelectorAll('[data-trail]')).toHaveLength(0);
  });

  it('that is still plain can take a look that is made, and keeps the name that the person gave it', async () => {
    open('libre');
    await press('Alerta');
    expect(packet('libre')).toEqual({ label: 'Alerta', shape: 'diamond', color: 'red', size: 22 });
    expect(screen.queryByText('O empieza con uno hecho:')).toBeNull();
    expect(undoSteps()).toBe(1);
  });

  it('takes the name of the look when nobody gave it one, unless it is in use', async () => {
    open('paquete-2');
    await press('Alerta');
    expect(packet('paquete-2')).toBeUndefined();
    expect(packet('alerta')).toMatchObject({ label: 'Alerta' });
    expect(openedNow()).toBe('packet file alerta');
    expect(undoSteps()).toBe(1);
  });

  it('takes the name of the look also in a file that was made in English', async () => {
    const still = Object.fromEntries(Object.entries(FLOW).filter(([key]) => key !== 'animate'));
    openDatum({ ...still, packets: { 'packet-2': {} }, edges: [] }, { kind: 'packet', name: 'packet-2', level: 'file' });
    await press('Alerta');
    expect(packet('packet-2')).toBeUndefined();
    expect(packet('alerta')).toMatchObject({ label: 'Alerta' });
  });

  it('waits in its place for who asked for less movement', () => {
    useUi.setState({ motion: 'reduced' });
    open('libre');
    expect(stage('libre').querySelector('style')).toBeNull();
    act(() => useUi.setState({ motion: 'full' }));
    expect(stage('libre').querySelector('style')?.textContent).toContain('@keyframes');
  });

  it.each(['own:caja', 'si:postgresql', 'cloud:aws-lambda', 'aws4:lambda'])('brings the drawing of the icon %s', (icon) => {
    open('libre', { ...FLOW, packets: { libre: { icon } } });
    const id = stage('libre').querySelector('use')?.getAttribute('href')?.slice(1);
    expect(id).toBeTruthy();
    expect(stage('libre').querySelector(`symbol[id="${id}"]`)).not.toBeNull();
  });

  it('says that without a shape an icon is needed', async () => {
    open('libre');
    await press('Forma: solo el ícono');
    expect(screen.getByText(/Sin forma solo se ve el ícono/)).toBeTruthy();
    await userEvent.type(screen.getByLabelText('Ícono'), 'own:caja{Enter}');
    expect(packet('libre')).toEqual({ shape: 'none', icon: 'own:caja' });
    expect(screen.queryByText(/Sin forma solo se ve el ícono/)).toBeNull();
  });

  it('changes of name in the actions that send it', async () => {
    open('pedido');
    await write('Nombre', 'Mi Compra');
    expect(getAt(docNow(), 'animate.steps.0.actions.0.packet')).toBe('mi-compra');
    expect(openedNow()).toBe('packet file mi-compra');
    expect(undoSteps()).toBe(1);
  });

  it('goes away at once when nobody uses it', async () => {
    open('libre');
    await press('Quitar libre');
    expect(packet('libre')).toBeUndefined();
    expect(openedNow()).toBeUndefined();
  });

  it('of all the pages carries only what all of them have, and does not write in the one of the page', async () => {
    open('doble', PAGES);
    const body = screen.getByLabelText('Cuerpo');
    expect([...body.querySelectorAll('option')].map((option) => option.value)).toEqual(['', 'pedido', 'error']);
    await userEvent.selectOptions(body, 'pedido');
    expect(currentFileDoc()).toMatchObject({ packets: { doble: { color: 'red', body: 'pedido' } } });
    expect(getAt(currentFileDoc() ?? {}, 'pages.0.diagram.packets.doble')).toEqual({ color: 'blue' });
    await press('Editar');
    fireEvent.change(screen.getByRole('textbox', { name: 'Texto del cuerpo' }), { target: { value: '{"id":2}' } });
    await press('Guardar');
    expect(getAt(currentFileDoc() ?? {}, 'bodies.pedido.text')).toBe('{"id":2}');
    expect(getAt(currentFileDoc() ?? {}, 'pages.0.diagram.bodies.pedido.text')).toBe('{"de":"la hoja"}');
    await userEvent.selectOptions(screen.getByLabelText('Cuerpo'), '');
    expect(getAt(currentFileDoc() ?? {}, 'packets.doble')).toEqual({ color: 'red' });
  });

  it('says the case and the step, and the tap, that send it', async () => {
    const send = { actions: [{ do: 'send', packet: 'libre', path: ['a', 'b'] }] };
    open('libre', { ...FLOW, format: 3, scenarios: [{ id: 'uno', title: 'Compra normal', steps: [send, send] }], taps: [{ on: 'a', ...send }] });
    await press('Quitar libre');
    expect(screen.getByRole('group', { name: /en uso/ }).textContent).toContain('El paquete libre está en uso en 3 lugares: paso 1 de «Compra normal», paso 2 de «Compra normal», al tocar A');
  });

  it('in use asks first and says where it is', async () => {
    open('pedido');
    await press('Quitar pedido');
    const ask = screen.getByRole('group', { name: /^El paquete pedido está en uso en 1 lugar/ });
    expect(ask.textContent).toContain('paso 1 de la animación');
    await userEvent.click(within(ask).getByRole('button', { name: 'Cancelar' }));
    expect(document.activeElement).toBe(button('Quitar pedido'));
    expect(undoSteps()).toBe(0);
    await press('Quitar pedido');
    await press('Eliminar y quitarlo de ahí');
    expect(packet('pedido')).toBeUndefined();
    expect(openedNow()).toBeUndefined();
  });

  it('of all the pages is not the one of the page, and does not see what only a page has', async () => {
    open('doble', PAGES);
    await press('Forma: cuadrado');
    expect(currentFileDoc()).toMatchObject({ packets: { doble: { shape: 'square' } } });
    expect(getAt(currentFileDoc() ?? {}, 'pages.0.diagram.packets.doble')).toEqual({ color: 'blue' });
    await userEvent.type(screen.getByLabelText('Ícono'), 'own:');
    expect((await within(await screen.findByRole('listbox')).findAllByRole('option')).map((o) => o.textContent)).toEqual(['own:cajaícono propio']);
  });

  it('can be looked at but not changed when the file is locked', () => {
    open('libre');
    act(() => useDoc.setState({ access: 'view' }));
    expect(screen.getByLabelText('Nombre').matches(':disabled')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Quitar libre' })).toBeNull();
    act(() => useDoc.setState({ access: 'edit' }));
  });
});
