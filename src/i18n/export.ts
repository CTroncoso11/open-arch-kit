import { exportEn } from './en/export.js';
import { exportEs } from './es/export.js';
import { inLang } from 'oak-format/engine/i18n/lang.js';

export const exportTexts = inLang(exportEs, exportEn);
