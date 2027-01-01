import { inLang } from 'oak-format/engine/i18n/lang.js';
import { discoverEn } from './en/discover.js';
import { discoverEs } from './es/discover.js';

export const discoverTexts = inLang(discoverEs, discoverEn);
