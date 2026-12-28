import { dataEditEn } from './en/data-edit.js';
import { dataEditEs } from './es/data-edit.js';
import { inLang } from 'oak-format/engine/i18n/lang.js';

export type DataEditTexts = typeof dataEditEs;
export const dataEditTexts = inLang(dataEditEs, dataEditEn);
