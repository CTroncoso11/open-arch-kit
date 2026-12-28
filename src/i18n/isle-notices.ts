import { islesNoticesEn } from './en/isle-notices.js';
import { islesNoticesEs } from './es/isle-notices.js';
import { inLang } from 'oak-format/engine/i18n/lang.js';

/** The short texts of the notices that float over the diagram. */
export const noticeTexts = inLang(islesNoticesEs, islesNoticesEn);
