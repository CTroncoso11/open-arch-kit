import { uiLang } from 'oak-format/engine/i18n/lang.js';
import { guideChaptersEn } from './en/guide-chapters.js';
import { guideChaptersEs } from './es/guide-chapters.js';

export type ChapterId = keyof typeof guideChaptersEs;

/** The title of a chapter in the language of the person. */
export const chapterTitle = (id: ChapterId): string => (uiLang() === 'en' ? guideChaptersEn : guideChaptersEs)[id];

/** All its titles: a person can write in any of the two. */
export const chapterTitles = (id: ChapterId): string[] => [guideChaptersEs[id], guideChaptersEn[id]];
