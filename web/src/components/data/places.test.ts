// @vitest-environment jsdom
import { expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { dataIn } from 'oak-format/engine/model/data/case-data.js';
import { definedPlaces, endpointPlaces, valuePlaces } from './places';

const steps = [{ actions: [{ do: 'send', packet: 'p', path: ['web', 'api.crear'], then: [{ do: 'insert', data: 'ventas', row: [2] }] }] }];
const DOC: JsonObject = {
  type: 'architecture',
  format: 3,
  packets: { p: { body: 'pedido' } },
  bodies: { pedido: { format: 'json', text: '{}' } },
  datasets: { ventas: { columns: [{ name: 'id', type: 'number' }], rows: [[1]] } },
  nodes: [{ id: 'web', title: 'Web' }, { id: 'api', title: 'API', table: 'ventas', endpoints: [{ id: 'crear', method: 'POST', path: '/x', body: 'pedido' }] }],
  edges: [{ from: 'web', to: 'api.crear', body: 'pedido' }],
  heat: { data: 'ventas', on: 'id', value: 'id' },
  scenarios: [{ id: 'uno', title: 'Uno', data: { ventas: 3 }, seen: { ventas: { on: 'api.crear' } }, steps }],
  taps: [{ on: 'api.crear', actions: [{ do: 'value', data: 'ventas', to: 1 }] }],
};

it('says where a body and a table are, with the names of the drawing', () => {
  expect(definedPlaces(DOC, '', 'bodies', 'pedido')).toEqual(['POST /x', 'Web → POST /x', 'paquete p']);
  expect(definedPlaces(DOC, '', 'datasets', 'ventas')).toEqual(['API', 'el mapa de calor', 'paso 1 de «Uno»']);
});

it('says all that names an endpoint', () => {
  expect(endpointPlaces(DOC, 'api', 'crear')).toEqual(['Web → POST /x', 'caso «Uno»', 'paso 1 de «Uno»', 'al tocar POST /x']);
  expect(endpointPlaces(DOC, 'web', 'crear')).toEqual([]);
});

it('says the steps and the taps that change a value, and no tap while another case has that name', () => {
  const change = { do: 'value', data: 'ventas', to: 2 };
  const first = { id: 'uno', title: 'Uno', data: { ventas: 3 }, steps: [...steps, { actions: [change] }] };
  const placesIn = (...others: JsonObject[]): string[] => {
    const doc: JsonObject = { ...DOC, scenarios: [first, ...others] };
    return dataIn(doc, 'uno').flatMap((datum) => valuePlaces(doc, 'uno', datum));
  };
  expect(placesIn()).toEqual(['paso 2 de «Uno»', 'al tocar POST /x']);
  expect(placesIn({ id: 'dos', data: { otro: 1 }, steps: [] })).toEqual(['paso 2 de «Uno»', 'al tocar POST /x']);
  expect(placesIn({ id: 'dos', data: { ventas: 1 }, steps: [] })).toEqual(['paso 2 de «Uno»']);
});

it('leaves nothing without a table when a page drops the one that the file has too', () => {
  const { datasets, ...rest } = DOC;
  const page = { ...rest, datasets, heat: undefined };
  const file: JsonObject = { type: 'pages', format: 3, datasets: datasets ?? {}, pages: [{ id: 'a', name: 'Una', diagram: JSON.parse(JSON.stringify(page)) as JsonObject }, { id: 'b', name: 'Otra', diagram: { type: 'architecture', nodes: [{ id: 'x', title: 'X', table: 'ventas' }], edges: [] } }] };
  expect(definedPlaces(file, 'pages.0.diagram', 'datasets', 'ventas')).toEqual([]);
  expect(definedPlaces(file, '', 'datasets', 'ventas')).toEqual(['Otra: X']);
});
