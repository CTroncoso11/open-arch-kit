import { dataPressesEn } from './en/data-presses.js';
import { dataPressesEs } from './es/data-presses.js';
import { inLang } from 'oak-format/engine/i18n/lang.js';

export const dataPressesTexts = inLang(dataPressesEs, dataPressesEn);
