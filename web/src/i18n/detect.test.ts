// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { detectScript, pickLang } from './detect';

describe('pickLang', () => {
  it.each([
    [undefined, undefined, ['es-CL', 'en'], 'es'],
    [undefined, undefined, ['pt-BR', 'en-US', 'es'], 'en'],
    [undefined, undefined, ['fr'], 'en'],
    [undefined, 'es', ['en-US'], 'es'],
    ['en', 'es', ['es-CL'], 'en'],
    ['xx', 'es', ['en'], 'es'],
  ] as const)('address %s, saved %s, browser %s: %s', (asked, saved, languages, lang) => {
    expect(pickLang(asked, saved, languages)).toBe(lang);
  });
});

describe('detectScript', () => {
  const run = (): void => {
    new Function(detectScript())();
  };
  afterEach(() => {
    document.documentElement.lang = '';
    document.cookie = 'oak-lang=; path=/; max-age=0';
    history.replaceState(null, '', '/');
  });

  it('sets the language of the page and the cookie, and cleans the address', () => {
    history.replaceState(null, '', '/?lang=es&k=1#/d/x');
    run();
    expect(document.documentElement.lang).toBe('es');
    expect(document.cookie).toContain('oak-lang=es');
    expect(location.href).toMatch(/\/\?k=1#\/d\/x$/);
  });

  it('keeps the saved choice over the browser', () => {
    document.cookie = 'oak-lang=es; path=/';
    run();
    expect(document.documentElement.lang).toBe('es');
  });
});
