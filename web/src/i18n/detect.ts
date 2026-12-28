import { LANG_COOKIE, type Lang } from 'oak-format/engine/i18n/lang.js';

/** The language asked for in the address (a link of the landing), else the saved one, else the first of the browser we have, else English. It must stay self-contained: its source is sent to the page. */
export function pickLang(asked: string | null | undefined, saved: string | null | undefined, languages: readonly string[]): Lang {
  for (const language of [asked ?? '', saved ?? '', ...languages]) {
    const code = language.slice(0, 2).toLowerCase();
    if (code === 'es' || code === 'en') return code;
  }
  return 'en';
}

const COOKIE_END = '; path=/; max-age=31536000; samesite=lax';

/** Runs in <head>, before any module: the texts of the modules are made in the language of <html>. The cookie tells the server. */
export const detectScript = (): string =>
  `(() => {
  const url = new URL(location.href);
  const saved = /(?:^|; )${LANG_COOKIE}=(\\w+)/.exec(document.cookie);
  const lang = (${pickLang.toString()})(url.searchParams.get('lang'), saved && saved[1], navigator.languages);
  document.documentElement.lang = lang;
  document.cookie = '${LANG_COOKIE}=' + lang + '${COOKIE_END}';
  if (url.searchParams.has('lang')) {
    url.searchParams.delete('lang');
    history.replaceState(history.state, '', url);
  }
})();`;

/** Remembers `lang` and opens the page again in it. */
export function switchLang(lang: Lang): void {
  document.cookie = `${LANG_COOKIE}=${lang}${COOKIE_END}`;
  location.reload();
}
