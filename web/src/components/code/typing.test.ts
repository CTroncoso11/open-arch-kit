import { describe, expect, it } from 'vitest';
import { isEmptyPair, spaced, typedPair, type Typed } from './typing';

const typed = (marked: string, letter: string): Typed | 'over' | undefined => {
  const caret = marked.indexOf('|');
  return typedPair(marked.slice(0, caret) + marked.slice(caret + 1), caret, letter);
};

describe('what closes by itself', () => {
  it('a bracket and some quotes, with the caret inside', () => {
    expect(typed('a |', '[')).toEqual({ text: '[]', back: 1 });
    expect(typed('a |', '"')).toEqual({ text: '""', back: 1 });
    expect(typed('a [fill: |]', '"')).toEqual({ text: '""', back: 1 });
  });

  it('what is closed already is only passed over', () => {
    expect(typed('a "A|"', '"')).toBe('over');
    expect(typed('a [w: 1|]', ']')).toBe('over');
  });

  it('nothing before a word, inside a text, or in the quotes of a body', () => {
    expect(typed('a |hola', '"')).toBeUndefined();
    expect(typed('a "uno |"', '[')).toBeUndefined();
    expect(typed('a "uno |"', ']')).toBeUndefined();
    expect(typed('a "uno|', '"')).toBeUndefined();
    expect(typed('body x json ""|', '"')).toBeUndefined();
    expect(typed('a |', 'b')).toBeUndefined();
  });

  it('an empty pair goes together', () => {
    expect(isEmptyPair('a []', 3)).toBe(true);
    expect(isEmptyPair('a ""', 3)).toBe(true);
    expect(isEmptyPair('a [x]', 3)).toBe(false);
  });

  it('an arrow does not touch the word before it', () => {
    expect(spaced('api', 3, '-> ')).toBe(' -> ');
    expect(spaced('api ', 4, '-> ')).toBe('-> ');
    expect(spaced('', 0, '-> ')).toBe('-> ');
    expect(spaced('api', 3, '[]')).toBe('[]');
  });
});
