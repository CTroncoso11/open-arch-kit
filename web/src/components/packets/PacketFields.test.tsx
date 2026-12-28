// @vitest-environment jsdom
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { useDoc } from '../../store/doc';
import { setupDom } from '../../test/setup-dom';
import { openDatum } from '../data/editor-fixture';
import { docNow } from '../inspector/parts/test-utils';

setupDom();

const FILE: JsonObject = {
  type: 'flow',
  format: 2,
  packets: { pedido: { label: 'Pedido' }, pago: { fields: [{ name: 'id', value: 7 }, { name: 'token', value: 'abc' }], open: 'always', headers: true } },
  nodes: [{ id: 'a' }, { id: 'b' }],
  edges: [{ from: 'a', to: 'b' }],
};

const edit = (name: string): void => openDatum(FILE, { kind: 'packet', name, level: 'file' });
const steps = (): number => useDoc.getState().past.length;
const packet = (name: string) => getAt(docNow(), `packets.${name}`);
const type = async (field: string, text: string): Promise<void> => {
  const input = screen.getByRole('textbox', { name: field });
  await userEvent.clear(input);
  await userEvent.type(input, `${text}{Enter}`);
};

beforeEach(() => useDoc.setState({ access: 'edit' }));

it('a new datum is seen on arrival, and its name and its value are written, each in one step', async () => {
  edit('pedido');
  await userEvent.click(screen.getByRole('button', { name: 'Agregar un dato' }));
  expect(packet('pedido')).toEqual({ label: 'Pedido', fields: [{ name: 'dato', value: null }], open: 'arrive' });
  expect(docNow().format).toBe(3);
  expect(steps()).toBe(1);
  await type('Nombre del dato 1', 'total');
  await type('Valor de total', '45990');
  expect(packet('pedido')).toMatchObject({ fields: [{ name: 'total', value: 45990 }] });
  expect(steps()).toBe(3);
});

it('hides a datum, takes it out and refuses a repeated name', async () => {
  edit('pago');
  await userEvent.click(screen.getAllByRole('checkbox', { name: 'Privado' })[1] as HTMLElement);
  expect(packet('pago')).toMatchObject({ fields: [{ name: 'id', value: 7 }, { name: 'token', value: 'abc', private: true }] });
  await type('Nombre del dato 2', 'id');
  expect(packet('pago')).toMatchObject({ fields: [{ name: 'id' }, { name: 'token' }] });
  await userEvent.click(screen.getByRole('button', { name: 'Quitar id' }));
  await userEvent.click(screen.getByRole('button', { name: 'Quitar token' }));
  expect(packet('pago')).toEqual({ open: 'always', headers: true });
});

it('chooses when the data is seen, and the headers only when it is', async () => {
  edit('pago');
  const when = screen.getByRole('radiogroup', { name: 'Muestra sus datos' });
  await userEvent.click(screen.getByRole('checkbox', { name: 'Mostrar también las cabeceras' }));
  expect(packet('pago')).not.toHaveProperty('headers');
  await userEvent.click(within(when).getByRole('radio', { name: 'Nunca' }));
  expect(packet('pago')).not.toHaveProperty('open');
  expect(screen.queryByRole('checkbox', { name: 'Mostrar también las cabeceras' })).toBeNull();
});

it('cannot be changed in a file that is only to look at', () => {
  edit('pago');
  act(() => useDoc.setState({ access: 'view' }));
  expect(screen.getByRole('textbox', { name: 'Valor de id' }).closest('fieldset')?.disabled).toBe(true);
});
