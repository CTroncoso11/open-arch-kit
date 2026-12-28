import { inLang } from 'oak-format/engine/i18n/lang.js';
import { liveGuardEn } from './en/live-guard.js';
import { liveGuardEs } from './es/live-guard.js';

/** What the local editor answers to other computers of the network. */
export const liveGuardTexts = inLang(liveGuardEs, liveGuardEn);
