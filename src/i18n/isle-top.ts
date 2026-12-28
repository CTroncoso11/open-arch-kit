import { isleTopEn } from './en/isle-top.js';
import { isleTopEs } from './es/isle-top.js';
import { inLang } from 'oak-format/engine/i18n/lang.js';

/** The texts of the two islands at the top. */
export const isleTopTexts = inLang(isleTopEs, isleTopEn);
