import { convertGrowthEn } from './en/convert-growth.js';
import { convertGrowthEs } from './es/convert-growth.js';
import { inLang } from 'oak-format/engine/i18n/lang.js';

export const convertGrowthTexts = inLang(convertGrowthEs, convertGrowthEn);
