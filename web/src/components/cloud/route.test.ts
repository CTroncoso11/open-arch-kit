import { describe, expect, it } from 'vitest';
import { isPublicRoute, parseRoute } from './route';

describe('the hash routes', () => {
  it('reads the exact link of a package and of one version', () => {
    expect(parseRoute('#/p/ana/marca')).toEqual({ kind: 'package', owner: 'ana', name: 'marca', version: undefined });
    expect(parseRoute('#/p/ana/marca/3')).toEqual({ kind: 'package', owner: 'ana', name: 'marca', version: 3 });
  });

  it('does not break with a link that was cut in the middle of an escape', () => {
    expect(parseRoute('#/p/ana/mar%C3%B')).toMatchObject({ kind: 'package', name: 'mar%C3%B' });
    expect(parseRoute('#/d/%E0%A4')).toEqual({ kind: 'doc', id: '%E0%A4' });
  });

  it('reads the whole text of a new diagram, also when it is cut', () => {
    const text = 'flow right\ntitle "a/b?c#d 100%"\n\na -> b';
    expect(parseRoute(`#/new/${encodeURIComponent(text)}`)).toEqual({ kind: 'new', text });
    expect(parseRoute('#/new/flow%0Aa%2')).toEqual({ kind: 'new', text: 'flow%0Aa%2' });
    expect(['#/new', '#/new/'].map(parseRoute)).toEqual([{ kind: 'new', text: undefined }, { kind: 'new', text: undefined }]);
    expect(parseRoute('#/news')).toEqual({ kind: 'home' });
  });

  it('only the community and the legal pages cover an open diagram', () => {
    const covers = (hash: string): boolean => isPublicRoute(parseRoute(hash));
    expect(['#/p', '#/p/ana/marca', '#/legal/terms'].map(covers)).toEqual([true, true, true]);
    expect(['', '#/d/uno', '#/s/abc', '#/t/abc', '#/c/abc', '#/new'].map(covers)).toEqual([false, false, false, false, false, false]);
  });
});
