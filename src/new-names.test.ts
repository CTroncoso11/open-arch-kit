import { describe, expect, it } from 'vitest';
import { fileNameOf, numbered, withTitle } from './new-names.js';

describe('numbered', () => {
  it.each<[string, string[], string]>([
    ['Nuevo diagrama', [], 'Nuevo diagrama'],
    ['Nuevo diagrama', ['Nuevo diagrama'], 'Nuevo diagrama (2)'],
    ['Nuevo diagrama', ['Nuevo diagrama', 'Nuevo diagrama (2)'], 'Nuevo diagrama (3)'],
    ['Nuevo diagrama', ['Nuevo diagrama', 'Nuevo diagrama (3)'], 'Nuevo diagrama (2)'],
    ['Nuevo diagrama', ['Nuevo diagrama (2)'], 'Nuevo diagrama'],
    ['Pagos', ['PAGOS'], 'Pagos (2)'],
    ['Pagos (2)', ['Pagos (2)'], 'Pagos (3)'],
  ])('%j with %j taken is %j', (name, taken, expected) => {
    expect(numbered(name, taken)).toBe(expected);
  });

  it('keeps the numbered name within the limit', () => {
    const name = 'a'.repeat(200);
    expect(numbered(name, [name])).toBe(`${'a'.repeat(196)} (2)`);
  });
});

describe('fileNameOf', () => {
  it.each([
    ['Nuevo diagrama (2)', 'Nuevo diagrama (2)'],
    ['  Ñandú   Flujo ', 'Ñandú Flujo'],
    ['../../fuera', 'fuera'],
    ['a/b\\c:d', 'a-b-c-d'],
    ['.oculto', 'oculto'],
    ['v1.2 plan', 'v1.2 plan'],
    ['fin...', 'fin'],
    ['a‮b\u0000c', 'abc'],
    ['???', 'x'],
    ['CON', 'x'],
    ['nul.txt', 'x'],
  ])('%j becomes %j', (text, expected) => {
    expect(fileNameOf(text, 'x')).toBe(expected);
  });

  it('caps the length', () => {
    expect(fileNameOf('a'.repeat(300), 'x')).toHaveLength(80);
  });
});

describe('withTitle', () => {
  it('changes a title that is there and adds none', () => {
    expect(withTitle({ type: 'pages', title: 'Nuevo documento' }, 'Plan')).toEqual({ type: 'pages', title: 'Plan' });
    expect(withTitle({ type: 'flow' }, 'Plan')).toEqual({ type: 'flow' });
  });
});
