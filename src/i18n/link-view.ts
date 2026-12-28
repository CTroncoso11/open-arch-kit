import { linkViewEn } from './en/link-view.js';
import { linkViewEs } from './es/link-view.js';
import { inLang } from 'oak-format/engine/i18n/lang.js';

/** The texts of the page that shows a diagram to read (`/e/<token>`). */
export const linkViewTexts = inLang(linkViewEs, linkViewEn);
