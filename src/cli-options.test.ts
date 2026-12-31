import { describe, expect, it } from 'vitest';
import { lookOf, scanOf } from './cli-options.js';
import { MOTION_PRESETS } from 'oak-format/engine/model/kinds.js';
import { formatError } from 'oak-format/engine/names.js';

describe('--scenario', () => {
  it('goes with the look of the file', () => {
    expect(lookOf({ scenario: 'sin-stock' }).scenario).toBe('sin-stock');
    expect(lookOf({}).scenario).toBeUndefined();
  });
});

describe('--motion', () => {
  it('takes every preset', () => {
    expect(MOTION_PRESETS.map((motion) => lookOf({ motion }).motion)).toEqual([...MOTION_PRESETS]);
    expect(lookOf({}).motion).toBeUndefined();
  });

  it('names the presets when it is another word', () => {
    let said = '';
    try {
      lookOf({ motion: 'wobble' });
    } catch (err) {
      said = formatError(err);
    }
    expect(said).toContain(`Movimiento desconocido: wobble. Usa ${MOTION_PRESETS.join(', ')}.`);
  });
});

describe('--max-files', () => {
  it('takes only whole numbers greater than zero', () => {
    expect(scanOf({ 'max-files': '9000' })).toEqual({ maxFiles: 9000 });
    expect(scanOf({})).toEqual({});
    for (const value of ['abc', '0', '-5', '1.5', '', ' ', '1e3', '0x10', 'Infinity', '99999999999999999999']) {
      expect(() => scanOf({ 'max-files': value }), value).toThrow('--max-files');
    }
  });
});
