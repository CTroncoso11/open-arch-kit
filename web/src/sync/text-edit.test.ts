import { sameDoc, textEdits } from 'oak-sync';
import { describe, expect, it } from 'vitest';
import { mapOffset, rebaseTyping } from './text-edit';

describe('mapOffset', () => {
  const edits = textEdits('uno\ndos\ntres\n', 'uno!\ndos\nXtres\n');

  it('moves a position past an edit and leaves one before it', () => {
    expect(mapOffset(2, edits)).toBe(2);
    expect(mapOffset(5, edits)).toBe(6);
    expect(mapOffset(12, edits)).toBe(14);
  });

  it('puts a position inside removed text where that text was', () => {
    expect(mapOffset(6, textEdits('uno dos tres', 'uno tres'))).toBe(4);
  });
});

describe('rebaseTyping', () => {
  it('puts what this tab typed on top of letters that arrived meanwhile', () => {
    expect(rebaseTyping('a: Uno\nb: Dos\n', 'a: Uno!\nb: Dos\n', 'a: Uno\nb: Dos y\n')).toBe('a: Uno!\nb: Dos y\n');
    expect(rebaseTyping('a\n', 'ab\n', 'a\n')).toBe('ab\n');
  });
});

describe('sameDoc', () => {
  it('counts an empty shared list or object as none, and nothing else', () => {
    expect(sameDoc({ type: 'flow', comments: [], positions: {} }, { type: 'flow' })).toBe(true);
    expect(sameDoc({ type: 'flow', comments: [{ id: 'c' }] }, { type: 'flow' })).toBe(false);
    expect(sameDoc({ type: 'flow', nodes: [] }, { type: 'flow' })).toBe(false);
    expect(sameDoc({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toBe(true);
  });
});
