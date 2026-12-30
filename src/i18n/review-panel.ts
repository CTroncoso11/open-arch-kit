import { reviewEn } from './en/review-panel.js';
import { reviewEs } from './es/review-panel.js';
import { inLang } from 'oak-format/engine/i18n/lang.js';

/** The panel of the editor that looks at the finished drawing and says what a person would see wrong. */
export const reviewTexts = inLang(reviewEs, reviewEn);
