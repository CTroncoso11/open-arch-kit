import { inLang } from 'oak-format/engine/i18n/lang.js';
import { filesEn } from './en/files.js';
import { filesEs } from './es/files.js';

/** What goes wrong with the files and the browser of this computer: a person reads it in the terminal, and an agent through the MCP. */
export const filesTexts = inLang(filesEs, filesEn);
