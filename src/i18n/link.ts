import { inLang } from 'oak-format/engine/i18n/lang.js';
import { linkEn } from './en/link.js';
import { linkEs } from './es/link.js';

export const linkTexts = inLang(linkEs, linkEn);
