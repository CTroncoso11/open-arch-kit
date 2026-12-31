import { describe, expect, it } from 'vitest';
import { freeId } from './free-id';

describe('freeId', () => {
  it('is the name itself while nobody has it, and else the first free number', () => {
    expect(freeId('pulse', [])).toBe('pulse');
    expect(freeId('pulse', ['pulse', 'pulse-2'])).toBe('pulse-3');
    expect(freeId('value', (id) => id === 'value', { separator: '' })).toBe('value2');
  });

  it('cuts the start so that the number fits', () => {
    expect(freeId('abcdefgh', ['abcdefgh'], { max: 8 })).toBe('abcdef-2');
  });
});
