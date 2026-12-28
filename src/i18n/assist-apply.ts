import { assistApplyEn } from './en/assist-apply.js';
import { assistApplyEs } from './es/assist-apply.js';
import { inLang } from 'oak-format/engine/i18n/lang.js';

/** Putting a change of the assistant in a diagram that changed since. */
export const assistApplyTexts = inLang(assistApplyEs, assistApplyEn);
