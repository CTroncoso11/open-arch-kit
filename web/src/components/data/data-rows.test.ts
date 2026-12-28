// @vitest-environment jsdom
import { renderHook, act } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { viewOf } from 'oak-format/engine/model/pages.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { useDoc } from '../../store/doc';
import { setupDom } from '../../test/setup-dom';
import { pieceNames } from '../canvas/player/targets';
import { openPartDoc } from '../inspector/parts/test-utils';
import { allPieces, dataRows, packetsSent, useDataRows } from './data-rows';
import { rowId, type DataRow } from './kinds';

setupDom();

function rowsOf(file: JsonObject, page?: string): DataRow[] {
  const view = viewOf(file, page);
  const doc = view && view.kind !== 'file' ? view.doc : undefined;
  return dataRows(file, page, doc, pieceNames(doc ?? {}, undefined, allPieces(doc ?? {})));
}
const said = (rows: readonly DataRow[]): Record<string, string> => Object.fromEntries(rows.map(({ key, about }) => [rowId(key), about]));
const boxes = (rows: readonly DataRow[]): Record<string, readonly string[]> => Object.fromEntries(rows.map(({ key, boxes: seen }) => [rowId(key), seen]));
const send = (packet: string, ...path: string[]): JsonObject => ({ do: 'send', packet, path });

const SHOP: JsonObject = {
  type: 'architecture',
  format: 3,
  packets: { pedido: { label: 'POST /pedidos', body: 'pedido' }, solo: {}, lleva: {}, tinte: {} },
  bodies: { pedido: { format: 'json', text: '{}' }, suelto: { format: 'xml', text: '<a/>' }, linea: { format: 'json', text: '1' } },
  datasets: { stock: { columns: [{ name: 'id', type: 'number' }], rows: [[1], [2], [3]] }, nada: { columns: [{ name: 'id', type: 'text' }], rows: [['a']] } },
  styles: { '.tintada': { order: 1, carry: 'tinte' } },
  nodes: [
    { id: 'web', title: 'Tienda' },
    { id: 'api', title: 'API', endpoints: [{ id: 'crear', method: 'POST', path: '/pedidos', status: 201, body: 'pedido' }, { id: 'ver', method: 'GET', path: '/pedidos/:id' }] },
    { id: 'db', title: 'Base', table: 'stock' },
    { id: 'copia', title: 'Copia', table: 'stock' },
  ],
  edges: [
    { from: 'web', to: 'api', body: 'linea' },
    { from: 'api', to: 'db', carry: 'lleva' },
    { from: 'api', to: 'copia', class: 'tintada' },
  ],
  scenarios: [
    {
      id: 'buena',
      title: 'Compra buena',
      data: { stock: 3, total: 46, vacio: null, fila: true },
      seen: { stock: { on: 'db' }, total: { travels: true }, fila: { on: 'api.crear' } },
      steps: [{ actions: [send('pedido', 'web', 'api', 'db')] }, { actions: [{ ...send('pedido', 'web', 'api'), then: [send('pedido', 'api', 'web')] }] }],
    },
  ],
};

describe('the rows of the data', () => {
  it('say where each one is used, in the words of the design', () => {
    const rows = rowsOf(SHOP);
    expect(said(rows)).toEqual({
      'value buena stock': 'Compra buena, en Base',
      'value buena total': 'Compra buena, viaja en el paquete',
      'value buena vacio': 'Compra buena, sin lugar',
      'value buena fila': 'Compra buena, en POST /pedidos',
      'packet file pedido': 'POST /pedidos, de Tienda a API y 2 más',
      'packet file solo': 'Aún no viaja',
      'packet file lleva': 'De API a Base',
      'packet file tinte': 'De API a Copia',
      'body file pedido': 'JSON, en el paquete pedido y 1 más',
      'body file suelto': 'XML, nadie lo usa',
      'body file linea': 'JSON, de Tienda a API',
      'table file stock': '3 filas, en Base y 1 más',
      'table file nada': '1 fila, nadie la usa',
      'endpoint api crear': 'Responde 201, en API',
      'endpoint api ver': 'En API',
    });
    expect(rows.filter(({ held }) => held !== undefined).map(({ held }) => held)).toEqual(['3', '46', 'vacío', 'sí']);
    expect(rows.find(({ key }) => key.kind === 'endpoint')?.name).toBe('POST /pedidos');
  });

  it('know the boxes where each one is seen', () => {
    expect(boxes(rowsOf(SHOP))).toEqual({
      'value buena stock': ['db'],
      'value buena total': [],
      'value buena vacio': [],
      'value buena fila': ['api'],
      'packet file pedido': ['web', 'api', 'db'],
      'packet file solo': [],
      'packet file lleva': ['api', 'db'],
      'packet file tinte': ['api', 'copia'],
      'body file pedido': ['web', 'api', 'db'],
      'body file suelto': [],
      'body file linea': ['web', 'api'],
      'table file stock': ['db', 'copia'],
      'table file nada': [],
      'endpoint api crear': ['api'],
      'endpoint api ver': ['api'],
    });
  });

  it('go to a row of a box as to its box', () => {
    const file: JsonObject = { ...SHOP, edges: [{ from: 'web', to: 'api.crear', carry: 'solo' }], scenarios: [] };
    expect(boxes(rowsOf(file))['packet file solo']).toEqual(['web', 'api']);
    expect(said(rowsOf(file))['packet file solo']).toBe('De Tienda a POST /pedidos');
  });
});

const PAGES: JsonObject = {
  type: 'pages',
  format: 3,
  packets: { comun: { body: 'comun' }, doble: {}, libre: {} },
  bodies: { comun: { format: 'json', text: '{}' } },
  pages: [
    {
      id: 'uno',
      name: 'Pedidos',
      diagram: {
        type: 'architecture',
        packets: { doble: { label: 'el mío' }, propio: {} },
        nodes: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B', endpoints: [{ id: 'x', method: 'GET', path: '/x' }] }],
        edges: [{ from: 'a', to: 'b' }],
        animate: { steps: [{ actions: [send('comun', 'a', 'b'), send('doble', 'a', 'b')] }] },
      },
    },
    { id: 'dos', name: 'Pagos', diagram: { type: 'flow', nodes: [{ id: 'c', label: 'C' }, { id: 'd', label: 'D' }], edges: [{ from: 'c', to: 'd' }], animate: { steps: [{ actions: [send('comun', 'c', 'd'), send('doble', 'c', 'd')] }] } } },
  ],
};

describe('the rows of a file with pages', () => {
  it('are those of the file and those of the page, each name with what it means there', () => {
    expect(said(rowsOf(PAGES, 'uno'))).toEqual({
      'packet file comun': 'En todo el archivo, de A a B y 1 más',
      'packet file doble': 'En todo el archivo, de C a D (Pagos). Esta página tiene el suyo con el mismo nombre',
      'packet file libre': 'En todo el archivo, aún no viaja',
      'packet page doble': 'el mío, de A a B',
      'packet page propio': 'Aún no viaja',
      'body file comun': 'En todo el archivo, JSON, en el paquete comun',
      'endpoint b x': 'En B',
    });
    expect(boxes(rowsOf(PAGES, 'uno'))).toMatchObject({ 'packet file comun': ['a', 'b'], 'packet file doble': [], 'packet page doble': ['a', 'b'], 'body file comun': ['a', 'b'] });
  });

  it('start with the page that is on the canvas', () => {
    expect(said(rowsOf(PAGES, 'dos'))).toEqual({
      'packet file comun': 'En todo el archivo, de C a D y 1 más',
      'packet file doble': 'En todo el archivo, de C a D',
      'packet file libre': 'En todo el archivo, aún no viaja',
      'body file comun': 'En todo el archivo, JSON, en el paquete comun',
    });
  });

  it('are still there when the page is in another file', () => {
    const file: JsonObject = { ...PAGES, pages: [{ id: 'fuera', name: 'Fuera', file: 'otro.oak' }, ...(PAGES.pages as JsonObject[])] };
    expect(said(rowsOf(file, 'fuera'))['packet file comun']).toBe('En todo el archivo, de A a B (Pedidos) y 1 más');
  });
});

describe('the rows of other types of diagram', () => {
  it('know the participants and the messages of a sequence', () => {
    const file: JsonObject = {
      type: 'sequence',
      format: 3,
      packets: { p: {} },
      bodies: { hola: { format: 'text', text: 'x' } },
      participants: [{ id: 'u', label: 'Ana' }, { id: 's', label: 'Servidor' }],
      steps: [{ from: 'u', to: 's', label: 'pide', body: 'hola' }],
      scenarios: [{ id: 'c', data: { n: 1 }, seen: { n: { on: 's' } }, steps: [{ actions: [send('p', 'u', 's')] }] }],
    };
    expect(said(rowsOf(file))).toEqual({ 'value c n': 'c, en Servidor', 'packet file p': 'De Ana a Servidor', 'body file hola': 'TEXT, de Ana a Servidor' });
    expect(boxes(rowsOf(file))['body file hola']).toEqual(['u', 's']);
  });

  it('know the chart, the heat map and the steps that read a table', () => {
    const datasets = { t: { columns: [{ name: 'k', type: 'text' }, { name: 'n', type: 'number' }], rows: [['a', 1]] } };
    const about = (file: JsonObject): string | undefined => said(rowsOf({ format: 3, datasets, ...file }))['table file t'];
    expect(about({ type: 'chart', kind: 'bar', data: { from: 't', x: 'k', y: 'n' } })).toBe('1 fila, en un gráfico');
    expect(about({ type: 'flow', nodes: [{ id: 'a', label: 'A' }], edges: [], heat: { data: 't', on: 'k', metric: 'n' } })).toBe('1 fila, en el mapa de calor');
    const step: JsonObject = { type: 'flow', nodes: [], edges: [], shapes: [{ id: 'g', kind: 'chart', chart: 'bar', data: { from: 't' } }], animate: { steps: [{ actions: [{ do: 'insert', data: 't', row: ['b', 2] }] }] } };
    expect(about(step)).toBe('1 fila, en un gráfico y 1 más');
    expect(boxes(rowsOf({ format: 3, datasets, ...step }))['table file t']).toEqual(['g']);
  });

  it.each(['flow', 'er', 'class', 'state', 'gantt', 'mindmap', 'gitgraph', 'sankey', 'chart', 'topic', 'wireframe', 'journey'])('are only the definitions in one without data: %s', (type) => {
    expect(said(rowsOf({ type, format: 3, packets: { p: {} } }))).toEqual({ 'packet file p': 'Aún no viaja' });
  });
});

it('names once each packet that some steps send, with those that wait for another one', () => {
  expect(packetsSent([{ actions: [{ do: 'send', packet: 'b', path: ['x', 'y'], then: [{ do: 'send', packet: 'a', path: ['y', 'x'] }] }] }, { actions: [{ do: 'send', packet: 'b', path: ['x', 'y'] }] }])).toEqual(['b', 'a']);
  expect(packetsSent([])).toEqual([]);
});

it('keeps the rows that did not change', () => {
  openPartDoc(structuredClone(SHOP), 'architecture');
  const { result } = renderHook(() => useDataRows());
  const before = result.current;
  act(() => void useDoc.getState().edit((doc) => ({ ...doc, scenarios: [{ ...(doc.scenarios as JsonObject[])[0], data: { stock: 4 } }] })));
  const [first, ...rest] = result.current;
  expect(first?.held).toBe('4');
  expect(rest.every((row) => before.includes(row))).toBe(true);
});

it('names a box with the value of its constant, as the drawing does', () => {
  openPartDoc({ type: 'architecture', format: 4, values: { version: '2.1' }, datasets: SHOP.datasets, nodes: [{ id: 'api', title: 'API {{version}}', table: 'stock' }], edges: [] } as JsonObject, 'architecture');
  const { result } = renderHook(() => useDataRows());
  expect(result.current.map(({ about }) => about)).toContain('3 filas, en API 2.1');
});

/** 300 boxes, each one with an endpoint and a connection that carries; 1000 data in all. */
export function bigFile(): JsonObject {
  const many = <T>(n: number, make: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => make(i));
  const id = (i: number): string => `caja-${i % 300}`;
  return {
    type: 'architecture',
    format: 3,
    packets: Object.fromEntries(many(200, (i) => [`paquete-${i}`, { label: `POST /${i}`, body: `cuerpo-${i % 100}` }])),
    bodies: Object.fromEntries(many(100, (i) => [`cuerpo-${i}`, { format: 'json', text: '{"a": 1}' }])),
    datasets: Object.fromEntries(many(20, (i) => [`tabla-${i}`, { columns: [{ name: 'id', type: 'number' }, { name: 'n', type: 'text' }], rows: many(100, (k) => [k, 'x']) }])),
    nodes: many(300, (i) => ({ id: id(i), title: `Caja ${i}`, table: `tabla-${i % 20}`, endpoints: [{ id: 'uno', method: 'GET', path: `/${i}`, body: `cuerpo-${i % 100}` }] })),
    edges: many(299, (i) => ({ from: id(i), to: id(i + 1), carry: `paquete-${i % 200}` })),
    scenarios: many(20, (c) => ({
      id: `caso-${c}`,
      data: Object.fromEntries(many(19, (i) => [`valor-${i}`, i])),
      seen: Object.fromEntries(many(19, (i) => [`valor-${i}`, { on: id(c * 15 + i) }])),
      steps: many(10, (s) => ({ actions: [send(`paquete-${c * 10 + s}`, id(s), id(s + 1))] })),
    })),
  };
}

it('is quick with 300 boxes and 1000 data', () => {
  const file = bigFile();
  const doc = structuredClone(file);
  expect(rowsOf(doc)).toHaveLength(1000);
  const times = Array.from({ length: 5 }, () => {
    const fresh = structuredClone(file);
    const from = performance.now();
    rowsOf(fresh);
    return performance.now() - from;
  }).sort((a, b) => a - b);
  process.stderr.write(`rows ms ${times.map((ms) => ms.toFixed(1)).join(' ')}\n`);
  expect(times[0]).toBeLessThan(60);
});
