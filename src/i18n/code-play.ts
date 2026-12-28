import { codePlayEn } from './en/code-play.js';
import { codePlayEs } from './es/code-play.js';
import { inLang } from 'oak-format/engine/i18n/lang.js';

/** What the numbers of the code are, for who tunes them, and the instant that the canvas shows. */
export const codePlayTexts = inLang(codePlayEs, codePlayEn);
