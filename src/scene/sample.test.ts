import { expect, it } from 'vitest';
import { motionSampleCss } from './sample.js';

it('rounds the small box of the editor as a drawing would, up to half of its short side', () => {
  const css = motionSampleCss({ durationMs: 1000, frames: [{ at: 0, radius: 9 }, { at: 50, radius: 64 }, { at: 100, radius: 9 }] }, 'm');
  expect([...css.matchAll(/rx:([^;}]+)/g)].map(([, value]) => value)).toEqual(['9px', '14px', '9px']);
});

it('blurs and shines', () => {
  const css = motionSampleCss({ durationMs: 1000, frames: [{ at: 0, blur: 4 }, { at: 100, blur: 0, glow: 12 }] }, 'm');
  expect(css).toMatch(/filter:blur\(4px\) drop-shadow\(0 0 0px #3a332c\)/);
  expect(css).toMatch(/filter:blur\(0px\) drop-shadow\(0 0 6px #3a332c\)/);
});
