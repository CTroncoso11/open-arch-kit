import { describe, expect, it } from 'vitest';
import { communityEn } from './en/community.js';
import { communityEs } from './es/community.js';

const shape = (value: unknown, path = ''): string[] => {
  if (typeof value === 'function') return [`${path}:fn`];
  if (typeof value !== 'object' || value === null) return [`${path}:${typeof value}`];
  return Object.entries(value)
    .flatMap(([key, inside]) => shape(inside, `${path}.${key}`))
    .sort();
};

describe('community texts', () => {
  it('has the same keys and types in both languages', () => {
    expect(shape(communityEn)).toEqual(shape(communityEs));
  });

  it('speaks both languages in the visible parts', () => {
    expect(communityEs.explore.publish).toBe('Publicar paquete');
    expect(communityEn.explore.publish).toBe('Publish package');
    expect(communityEs.lists.favourites).toBe('Favoritos');
    expect(communityEn.lists.favourites).toBe('Favourites');
    expect(communityEs.card.official).toBe('Hecho por Oak');
    expect(communityEn.card.official).toBe('Made by Oak');
    expect(communityEs.common.signInNeeded).not.toBe(communityEn.common.signInNeeded);
  });

  it('keeps the same legal sections and paragraphs in both languages', () => {
    expect(communityEn.legal.terms.sections.map((section) => section.paragraphs?.length ?? 0)).toEqual(communityEs.legal.terms.sections.map((section) => section.paragraphs?.length ?? 0));
    expect(communityEn.legal.privacy.sections.map((section) => section.bullets?.length ?? section.paragraphs?.length ?? 0)).toEqual(
      communityEs.legal.privacy.sections.map((section) => section.bullets?.length ?? section.paragraphs?.length ?? 0),
    );
    expect(communityEs.legal.draft).toContain('Borrador');
    expect(communityEn.legal.draft).toContain('Draft');
  });
});
