import { inLang } from 'oak-format/engine/i18n/lang.js';
import { assistAskEn } from './en/assist-ask.js';
import { assistAskEs } from './es/assist-ask.js';

export const assistAskTexts = inLang(assistAskEs, assistAskEn);
