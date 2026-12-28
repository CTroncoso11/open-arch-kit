import { motionPanelTexts } from '../../../../src/i18n/motion-panel.ts';
import type { MotionDefinition } from 'oak-format/engine/model/scene/data.js';
import { PALETTE, tint } from 'oak-format/engine/specs/color.js';

const TEXTS = motionPanelTexts().examples;

/** What a new animation without an example has: it grows, so there is something to see and to change. */
export const FIRST_MOTION: MotionDefinition = { durationMs: 600, frames: [{ at: 0, scale: 1 }, { at: 100, scale: 1.2 }] };

const MOTIONS: Readonly<Record<keyof typeof TEXTS, MotionDefinition>> = {
  pulse: { durationMs: 600, frames: [{ at: 0, scale: 1 }, { at: 50, scale: 1.1, ease: 'out' }, { at: 100, scale: 1 }] },
  shake: { durationMs: 500, frames: [{ at: 0, x: 0 }, { at: 20, x: -6 }, { at: 40, x: 6 }, { at: 60, x: -4 }, { at: 80, x: 4 }, { at: 100, x: 0 }] },
  breathe: { durationMs: 3000, frames: [{ at: 0, scale: 1, y: 0 }, { at: 50, scale: 1.04, y: -4 }, { at: 100, scale: 1, y: 0 }] },
  appear: { durationMs: 700, frames: [{ at: 0, scale: 0.9, y: 16, opacity: 0 }, { at: 100, scale: 1, y: 0, opacity: 1, ease: 'back' }] },
  alarm: {
    durationMs: 900,
    frames: [
      { at: 0, shadowColor: 'red', shadowX: 0, shadowY: 0, shadowBlur: 0, shadowOpacity: 0 },
      { at: 50, shadowBlur: 18, shadowOpacity: 0.9, fill: tint(PALETTE.red, 0.75), stroke: 'red', color: 'red', ease: 'out' },
      { at: 100, shadowColor: 'red', shadowX: 0, shadowY: 0, shadowBlur: 0, shadowOpacity: 0 },
    ],
  },
};

export interface MotionExample {
  name: string;
  about: string;
  motion: MotionDefinition;
}

/** Ready animations to start from, with their name in the language of the editor. */
export const EXAMPLES: readonly MotionExample[] = (Object.keys(MOTIONS) as (keyof typeof MOTIONS)[]).map((key) => ({ ...TEXTS[key], motion: MOTIONS[key] }));
