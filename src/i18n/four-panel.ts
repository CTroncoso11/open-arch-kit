import { inLang } from 'oak-format/engine/i18n/lang.js';
import { fourPanelEn } from './en/four-panel.js';
import { fourPanelEs } from './es/four-panel.js';

export type FourPanelTexts = typeof fourPanelEs;
export const fourPanelTexts = inLang(fourPanelEs, fourPanelEn);
