// @vitest-environment jsdom
import { act, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { useDoc } from '../../store/doc';
import { setupDom } from '../../test/setup-dom';
import { openDatum, openedNow, press, undoSteps, write } from './editor-fixture';
import { rowId, type DatumKey } from './kinds';
import { useDataPanel } from './store';

setupDom();

const DOC: JsonObject = {
  type: 'architecture',
  format: 3,
  packets: { pedido: {} },
  bodies: { cobro: { format: 'json', text: '{}' } },
  datasets: { ventas: { columns: [{ name: 'id', type: 'number' }], rows: [[1]] } },
  nodes: [{ id: 'api', endpoints: [{ id: 'ver', method: 'GET', path: '/x' }] }],
  edges: [],
  scenarios: [{ id: 'uno', data: { stock: 3 }, steps: [] }],
};
const KEYS: readonly [DatumKey, string][] = [
  [{ kind: 'packet', name: 'pedido', level: 'file' }, 'pedido'],
  [{ kind: 'body', name: 'cobro', level: 'file' }, 'cobro'],
  [{ kind: 'table', name: 'ventas', level: 'file' }, 'ventas'],
  [{ kind: 'endpoint', box: 'api', id: 'ver' }, '/x'],
  [{ kind: 'value', caseId: 'uno', name: 'stock' }, 'stock'],
];

it.each(KEYS)('what was made just now ($kind) has its name selected, only once', (key, name) => {
  useDataPanel.setState({ made: key });
  openDatum(DOC, key);
  const field = document.activeElement;
  expect(field).toBeInstanceOf(HTMLInputElement);
  if (!(field instanceof HTMLInputElement)) return;
  expect(field.value).toBe(name);
  expect([field.selectionStart, field.selectionEnd]).toEqual([0, name.length]);
  expect(useDataPanel.getState().made).toBeUndefined();
});

it.each(KEYS)('what was there ($kind) leaves the keyboard where it is, and is taken out with its button', async (key) => {
  openDatum(DOC, key);
  expect(document.activeElement).toBe(document.body);
  await press(/^Quitar /);
  expect(openedNow()).toBeUndefined();
  expect(undoSteps()).toBe(1);
});

it('a value follows its new name', async () => {
  openDatum(DOC, { kind: 'value', caseId: 'uno', name: 'stock' });
  await write('Nombre', 'quedan');
  expect(openedNow()).toBe(rowId({ kind: 'value', caseId: 'uno', name: 'quedan' }));
});

it.each(KEYS)('nothing can be changed ($kind) in a file that is only to look at', (key) => {
  openDatum(DOC, key);
  act(() => useDoc.setState({ access: 'view' }));
  for (const field of screen.getAllByRole('textbox')) expect(field.matches(':disabled')).toBe(true);
  expect(screen.queryByRole('button', { name: /^Quitar / })).toBeNull();
  act(() => useDoc.setState({ access: 'edit' }));
});

it('what is not in the file any more shows nothing', () => {
  openDatum(DOC, { kind: 'packet', name: 'otro', level: 'file' });
  expect(screen.queryByRole('textbox')).toBeNull();
});
