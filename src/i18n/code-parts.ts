import { codePartsEn } from './en/code-parts.js';
import { codePartsEs } from './es/code-parts.js';
import { inLang } from 'oak-format/engine/i18n/lang.js';

/** The parts of the code editor: its list, its keys, its problem bar and its number bar. */
export const codePartsTexts = inLang(codePartsEs, codePartsEn);
