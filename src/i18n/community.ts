import { communityEn } from './en/community.js';
import { communityEs } from './es/community.js';
import { inLang } from 'oak-format/engine/i18n/lang.js';

export type CommunityTexts = typeof communityEs;
export const communityTexts = inLang(communityEs, communityEn);
