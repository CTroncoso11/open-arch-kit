import { convertEn } from './en/convert.js';
import { convertEs } from './es/convert.js';
import { inLang } from 'oak-format/engine/i18n/lang.js';

export const convertTexts = inLang(convertEs, convertEn);
