import { templatesEn } from './en/templates.js';
import { templatesEs } from './es/templates.js';
import { inLang } from 'oak-format/engine/i18n/lang.js';

export const templatesTexts = inLang(templatesEs, templatesEn);
