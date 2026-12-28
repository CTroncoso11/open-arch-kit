import { codeColorEn } from './en/code-color.js';
import { codeColorEs } from './es/code-color.js';
import { inLang } from 'oak-format/engine/i18n/lang.js';

/** The colour wheel over the code. */
export const codeColorTexts = inLang(codeColorEs, codeColorEn);
