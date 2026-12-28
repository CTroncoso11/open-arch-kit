// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { Dataset } from 'oak-format/engine/model/data/types.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { pieceIndex } from 'oak-format/engine/model/scene/targets.js';
import type { CaseDatum } from 'oak-format/engine/model/data/case-data.js';
import { firstDataAction, hasWhatItNeeds, isWithoutPiece, newRow, nextValue, valueAt } from './first-action';
import { fits, namedBy, wantOf } from './targets';

const DOC: JsonObject = {
  type: 'architecture',
  zones: [{ id: 'z', title: 'Zona', nodes: [{ id: 'dentro', title: 'Dentro' }] }],
  nodes: [{ id: 'n', title: '1.250 pedidos', endpoints: [{ id: 'crear', method: 'POST', path: '/x' }] }, { id: 'm', title: 'API' }],
  edges: [{ from: 'n', to: 'm' }],
};
const index = pieceIndex(DOC);
const sales: Dataset = { columns: [{ name: 'id', type: 'number' }, { name: 'estado', type: 'text' }], rows: [[1, 'creado'], [7, 'pagado']] };
const empty: Dataset = { columns: sales.columns, rows: [] };
const keys: Dataset = { columns: [{ name: 'sku', type: 'text' }], rows: [['a'], ['3']] };

const given = (own: Partial<Definitions> = {}): Definitions => ({ colors: {}, styles: {}, ...own });

describe('a new action of format 3', () => {
  it('starts with something that the file can play', () => {
    const definitions = given({ datasets: { vacia: empty, ventas: sales }, packets: { p: {} } });
    expect(firstDataAction('count', ['n'], index, definitions)).toEqual({ do: 'count', on: 'n', from: 0, to: 1250 });
    expect(firstDataAction('count', ['m'], index, definitions)).toMatchObject({ to: 100 });
    expect(firstDataAction('camera', [], index, definitions)).toEqual({ do: 'camera' });
    expect(firstDataAction('camera', [{ from: 'n', to: 'm' }, 'z'], index, definitions)).toEqual({ do: 'camera', to: 'z' });
    expect(firstDataAction('insert', [], index, definitions)).toEqual({ do: 'insert', data: 'vacia', row: [1, ''] });
    expect(firstDataAction('update', [], index, definitions)).toEqual({ do: 'update', data: 'ventas', key: 7, cells: { estado: 'pagado' } });
    expect(firstDataAction('delete', [], index, definitions)).toEqual({ do: 'delete', data: 'ventas', key: 7 });
    expect(firstDataAction('select', [], index, definitions)).toEqual({ do: 'select', data: 'ventas', where: { estado: 'pagado' } });
    expect(firstDataAction('data', [], index, definitions)).toEqual({ do: 'data', packet: 'p' });
  });

  it('starts from the datum of the case as it is at that step', () => {
    const stock: CaseDatum = { name: 'stock', value: 3, isPrivate: false, changes: [{ step: 0, path: [0], to: 2 }, { step: 2, path: [0], to: 0 }] };
    expect([0, 1, 2].map((step) => valueAt(stock, step))).toEqual([2, 2, 0]);
    expect(firstDataAction('value', [], index, given(), { data: [stock], step: 1 })).toEqual({ do: 'value', data: 'stock', to: 1 });
    expect([true, 'x', null].map(nextValue)).toEqual([false, 'x', null]);
    expect(firstDataAction('value', [], index, given())).toBeUndefined();
    expect([hasWhatItNeeds('value', given(), [stock]), hasWhatItNeeds('value', given())]).toEqual([true, false]);
    expect(isWithoutPiece('value')).toBe(true);
  });

  it('waits for what it needs', () => {
    expect(firstDataAction('write', ['z'], index, given())).toBeUndefined();
    expect(hasWhatItNeeds('insert', given({ datasets: { vacia: empty } }))).toBe(true);
    expect(hasWhatItNeeds('delete', given({ datasets: { vacia: empty } }))).toBe(false);
    expect(hasWhatItNeeds('update', given({ datasets: { keys } }))).toBe(false);
    expect(hasWhatItNeeds('data', given())).toBe(false);
    expect(hasWhatItNeeds('count', given())).toBe(true);
    expect(['camera', 'data', 'insert', 'send'].map((kind) => isWithoutPiece(kind as 'camera'))).toEqual([true, true, true, false]);
  });

  it('never repeats a key', () => {
    expect(newRow(sales)).toEqual([8, 'pagado']);
    expect(newRow(keys)).toEqual(['4']);
    expect(newRow({ ...sales, rows: [[-5, 'x'], [2.5, 'y']] })[0]).toBe(3);
  });
});

describe('the pieces that each action takes', () => {
  it('a text only where there is one, and the view where there is a place', () => {
    expect((['m', 'z', 'zz', { from: 'n', to: 'm' }] as const).map((target) => [fits('text', target, index), fits('box', target, index), fits('one', target, index)])).toEqual([[true, true, true], [false, true, true], [false, false, true], [false, false, true]]);
    expect([wantOf('count'), wantOf('camera'), wantOf('set'), wantOf('hide')]).toEqual(['text', 'box', 'one', 'many']);
  });

  it('are outlined, and the actions about data have none', () => {
    expect(namedBy({ do: 'camera', to: 'm' })).toEqual(['m']);
    expect(namedBy({ do: 'camera' })).toEqual([]);
    expect(namedBy({ do: 'delete', data: 'ventas', key: 1 })).toEqual([]);
    expect(namedBy({ do: 'write', on: 'n', text: '' })).toEqual(['n']);
  });
});
