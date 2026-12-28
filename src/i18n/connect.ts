import { connectEn } from './en/connect.js';
import { connectEs } from './es/connect.js';
import { inLang } from 'oak-format/engine/i18n/lang.js';

export const connectTexts = inLang(connectEs, connectEn);
