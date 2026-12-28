import { islePlayerEn } from './en/isle-player.js';
import { islePlayerEs } from './es/isle-player.js';
import { inLang } from 'oak-format/engine/i18n/lang.js';

/** The player that the dock turns into. */
export const islePlayerTexts = inLang(islePlayerEs, islePlayerEn);
