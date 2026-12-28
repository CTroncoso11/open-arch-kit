// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { cleanName, colorFor, guestName, IDENTITY_KEY, initials, loadIdentity, MAX_NAME, PRESENCE_COLORS, saveIdentity } from './identity';

beforeEach(() => localStorage.clear());

describe('identity', () => {
  it('picks a stable palette color from the id', () => {
    expect(colorFor('abc')).toBe(colorFor('abc'));
    const colors = new Set(Array.from({ length: 64 }, (_, i) => colorFor(`tab-${i}`)));
    for (const c of colors) expect(PRESENCE_COLORS).toContain(c);
    expect(colors.size).toBeGreaterThan(4);
  });

  it('names guests "Invitado N" with a short number', () => {
    expect(guestName(() => 0)).toBe('Invitado 1');
    expect(guestName(() => 0.999)).toBe('Invitado 99');
  });

  it('cleans names and cuts them to the limit', () => {
    expect(cleanName('  Ana   María  ')).toBe('Ana María');
    expect(cleanName('x'.repeat(MAX_NAME + 5))).toHaveLength(MAX_NAME);
    expect(cleanName('   ')).toBe('');
  });

  it.each([
    ['Ana Pérez', 'AP'],
    ['Invitado 42', '42'],
    ['Claude', 'CL'],
    ['  bea  ', 'BE'],
  ])('initials of %s are %s', (name, out) => {
    expect(initials(name)).toBe(out);
  });

  it('creates, keeps and reuses the identity of this browser', () => {
    const first = loadIdentity(localStorage, 'seed');
    expect(first.name).toMatch(/^Invitado \d{1,2}$/);
    expect(first.color).toBe(colorFor('seed'));
    expect(loadIdentity(localStorage, 'other')).toEqual(first);
    saveIdentity(localStorage, { name: 'Ana', color: '#1864ab' });
    expect(loadIdentity(localStorage, 'seed')).toEqual({ name: 'Ana', color: '#1864ab' });
  });

  it('replaces a broken stored identity and works without storage', () => {
    localStorage.setItem(IDENTITY_KEY, '{"name":"","color":"rojo"}');
    expect(loadIdentity(localStorage, 'seed').name).toMatch(/^Invitado/);
    localStorage.setItem(IDENTITY_KEY, 'no-json');
    expect(loadIdentity(localStorage, 'seed').color).toBe(colorFor('seed'));
    expect(loadIdentity(undefined, 'seed').color).toBe(colorFor('seed'));
  });
});
