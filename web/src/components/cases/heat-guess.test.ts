import { describe, expect, it } from 'vitest';
import type { Dataset } from 'oak-format/engine/model/data/types.js';
import { guessHeat } from './heat-guess';

const set = (columns: Dataset['columns'], ...rows: Dataset['rows']): Dataset => ({ columns, rows });

describe('guessHeat', () => {
  it('takes the column that names the boxes, the hour and the first number that is not the key', () => {
    const table = set(
      [
        { name: 'id', type: 'number' },
        { name: 'nota', type: 'text' },
        { name: 'servicio', type: 'text' },
        { name: 'hora', type: 'number' },
        { name: 'latencia', type: 'number' },
      ],
      [1, 'x', 'api', 9, 40],
    );
    expect(guessHeat('dia', table, new Set(['api']))).toEqual({ metric: 'latencia', data: 'dia', on: 'servicio', time: 'hora' });
  });

  it('says nothing for a table without numbers', () => {
    expect(guessHeat('x', set([{ name: 'servicio', type: 'text' }], ['api']), new Set(['api']))).toBeUndefined();
  });
});
