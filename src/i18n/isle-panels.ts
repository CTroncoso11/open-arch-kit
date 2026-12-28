import { panelsEn } from './en/isle-panels.js';
import { panelsEs } from './es/isle-panels.js';
import { inLang } from 'oak-format/engine/i18n/lang.js';

/** The frame of a panel: a card beside the drawing, or a sheet on a phone. */
export const panelFrameTexts = inLang(panelsEs, panelsEn);
