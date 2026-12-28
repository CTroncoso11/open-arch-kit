import { commandsEn } from './en/commands.js';
import { commandsEs } from './es/commands.js';
import { inLang } from 'oak-format/engine/i18n/lang.js';

export const commandsTexts = inLang(commandsEs, commandsEn);
