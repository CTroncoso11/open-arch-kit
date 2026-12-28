import { AsyncLocalStorage } from 'node:async_hooks';
import type { IncomingMessage } from 'node:http';
import { isLang, LANG_COOKIE, langFrom, type Lang } from 'oak-format/engine/i18n/lang.js';

const speaking = new AsyncLocalStorage<Lang>();
langFrom(() => speaking.getStore() ?? 'es');

type Head = Pick<IncomingMessage, 'headers'>;

function editorLang(req: Head): Lang | undefined {
  const value = new RegExp(`(?:^|;\\s*)${LANG_COOKIE}=(\\w+)`).exec(req.headers.cookie ?? '')?.[1];
  return isLang(value) ? value : undefined;
}

/** The language the editor asked for in its cookie; Spanish for the CLI, the MCP server and anyone else. */
export const requestLang = (req: Head): Lang => editorLang(req) ?? 'es';

/** For a page that a person can open before the editor: without its cookie, the first of the browser that we have, else English, as the editor picks it. */
export function visitorLang(req: Head): Lang {
  const asked = (req.headers['accept-language'] ?? '')
    .split(',')
    .map((part) => ({ lang: part.trim().slice(0, 2).toLowerCase(), weight: Number(/;\s*q=([\d.]+)/.exec(part)?.[1] ?? 1) }))
    .filter(({ weight }) => weight > 0)
    .sort((a, b) => b.weight - a.weight)
    .map(({ lang }) => lang);
  return editorLang(req) ?? asked.find(isLang) ?? 'en';
}

/** Runs `answer`, and all it waits for, in `lang`. */
export const speakIn = <T>(lang: Lang, answer: () => T): T => speaking.run(lang, answer);
