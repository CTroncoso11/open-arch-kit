import { describe, expect, it } from 'vitest';
import { connectHash, docHash, legalUrl, parseRoute, pkgHash, PACKAGES_HASH } from '../cloud/route';

describe('community routes', () => {
  it('keeps the document, share, invite and connect routes', () => {
    expect(parseRoute('#/')).toEqual({ kind: 'home' });
    expect(parseRoute('#/d/d1')).toEqual({ kind: 'doc', id: 'd1' });
    expect(parseRoute('#/s/tok')).toEqual({ kind: 'share', token: 'tok' });
    expect(parseRoute('#/t/inv')).toEqual({ kind: 'invite', token: 'inv' });
    expect(parseRoute('#/c/ABCD')).toEqual({ kind: 'connect', token: 'ABCD' });
    expect(docHash('d1')).toBe('#/d/d1');
    expect(connectHash('ABCD')).toBe('#/c/ABCD');
  });

  it('opens explore, a package, an exact version and the legal pages', () => {
    expect(parseRoute(PACKAGES_HASH)).toEqual({ kind: 'packages' });
    expect(parseRoute('#/p/')).toEqual({ kind: 'packages' });
    expect(parseRoute('#/p?kind=styles')).toEqual({ kind: 'packages' });
    expect(parseRoute('#/p/oak/brand')).toEqual({ kind: 'package', owner: 'oak', name: 'brand', version: undefined });
    expect(parseRoute('#/p/oak/brand/2')).toEqual({ kind: 'package', owner: 'oak', name: 'brand', version: 2 });
    expect(parseRoute('#/p/a%20b/c%2Fd/7')).toEqual({ kind: 'package', owner: 'a b', name: 'c/d', version: 7 });
    expect(parseRoute('#/legal/terms')).toEqual({ kind: 'legal', page: 'terms' });
    expect(parseRoute('#/legal/privacy')).toEqual({ kind: 'legal', page: 'privacy' });
  });

  it('builds the links of a package and its versions', () => {
    expect(pkgHash('oak', 'brand')).toBe('#/p/oak/brand');
    expect(pkgHash('oak', 'brand', 2)).toBe('#/p/oak/brand/2');
    expect(pkgHash('a b', 'c/d')).toBe('#/p/a%20b/c%2Fd');
    expect(legalUrl('terms')).toBe('https://openarchkit.dev/es/terms/');
    expect(legalUrl('privacy')).toBe('https://openarchkit.dev/es/privacy/');
  });
});
