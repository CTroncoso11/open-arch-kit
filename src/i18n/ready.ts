import { readyEn } from './en/ready.js';
import { readyEs } from './es/ready.js';
import { inLang } from 'oak-format/engine/i18n/lang.js';

export type ReadyTexts = typeof readyEs;
export const readyTexts = inLang(readyEs, readyEn);
/** For what stays written in a diagram: the language of the diagram, else that of the editor. */
export const readyTextsFor = (lang: unknown): ReadyTexts => (lang === 'en' ? readyEn : lang === 'es' ? readyEs : readyTexts());
