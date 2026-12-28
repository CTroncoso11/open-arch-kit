import { isleSelectionEn } from './en/isle-selection.js';
import { isleSelectionEs } from './es/isle-selection.js';
import { inLang } from 'oak-format/engine/i18n/lang.js';

/** The bar over the selection and the selection in the dock. */
export const isleSelectionTexts = inLang(isleSelectionEs, isleSelectionEn);
