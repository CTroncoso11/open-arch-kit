import { describe, expect, it } from 'vitest';
import { inLang, uiLang } from 'oak-format/engine/i18n/lang.js';
import { requestLang, speakIn } from './request-lang.js';

const texts = inLang({ save: 'Guardar' }, { save: 'Save' });

describe('inLang', () => {
  it('is Spanish until someone asks for another language', () => {
    expect(texts().save).toBe('Guardar');
  });

  it('keeps the language of each request while others run', async () => {
    const say = async (): Promise<string> => {
      await new Promise((ok) => setTimeout(ok, 5));
      return texts().save;
    };
    expect(await Promise.all([speakIn('en', say), speakIn('es', say)])).toEqual(['Save', 'Guardar']);
    expect(uiLang()).toBe('es');
  });
});

describe('requestLang', () => {
  it.each([
    ['oak-lang=en', 'en'],
    ['a=1; oak-lang=en; b=2', 'en'],
    ['oak-lang=es', 'es'],
    ['not-oak-lang=en', 'es'],
    ['oak-lang=fr', 'es'],
    [undefined, 'es'],
  ])('%s is %s', (cookie, lang) => {
    expect(requestLang({ headers: cookie === undefined ? {} : { cookie } })).toBe(lang);
  });
});
