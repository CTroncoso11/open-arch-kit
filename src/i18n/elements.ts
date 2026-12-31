import { inLang } from 'oak-format/engine/i18n/lang.js';
import { elementsEn } from './en/elements.js';
import { elementsEs } from './es/elements.js';

export type ElementsTexts = typeof elementsEs;
export const elementsTexts = inLang(elementsEs, elementsEn);
