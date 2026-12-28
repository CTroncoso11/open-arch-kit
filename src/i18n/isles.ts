import { islesEn } from './en/isles.js';
import { islesEs } from './es/isles.js';
import { inLang } from 'oak-format/engine/i18n/lang.js';

/** The names of the actions of the editor, wherever they are seen: a bar, a menu, the search or the list of shortcuts. */
export const islesTexts = inLang(islesEs, islesEn);
