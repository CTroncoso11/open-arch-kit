import { describe, expect, it } from 'vitest';
import { newNoteUrl, noteText } from './obsidian';

describe('noteText', () => {
  it('uses a fence longer than three backticks inside the diagram', () => {
    expect(noteText('uno\n```\nfin')).toBe('````oak\nuno\n```\nfin\n````\n');
  });

  it('uses a fence longer than four backticks inside the diagram', () => {
    expect(noteText('uno\n````\nfin')).toBe('`````oak\nuno\n````\nfin\n`````\n');
  });
});

describe('newNoteUrl', () => {
  it('replaces the characters that a note name cannot have', () => {
    expect(newNoteUrl('a/b: c?')).toBe('obsidian://new?name=a%20b%20c&clipboard=true');
  });

  it('falls back to Oak when there is no name left', () => {
    expect(newNoteUrl('')).toBe('obsidian://new?name=Oak&clipboard=true');
  });
});
