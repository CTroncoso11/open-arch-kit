import type { MotionPreset } from '../../../api/client';
import { canvasTexts } from '../../../../../src/i18n/canvas.ts';

export const MOTION_LABELS: Record<MotionPreset, string> = canvasTexts().player.presets;

export const MOTION_HINTS: Record<MotionPreset, string> = canvasTexts().player.hints;
