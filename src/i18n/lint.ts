import { lintEn } from './en/lint.js';
import { lintEs } from './es/lint.js';
import { inLang } from 'oak-format/engine/i18n/lang.js';

/** What `lint` says, in the CLI and in the MCP tools. */
export const lintTexts = inLang(lintEs, lintEn);
