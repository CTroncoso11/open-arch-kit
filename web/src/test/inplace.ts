import type { Inplace } from '../components/canvas/inplace';
import type { ScreenRect } from '../components/canvas/InlineTextEditor';

/** An editor placement over `rect` at zoom 1, in the theme's label look. */
export const placeAt = (rect: ScreenRect): Inplace => ({
  rect,
  zoom: 1,
  look: { family: 'sans-serif', size: 11.5, weight: '400', italic: false, letterSpacing: 'normal', transform: 'none', color: '#14272a', halo: undefined, lineHeight: 14, align: 'center', valign: 'middle', inset: { top: 0, right: 0, bottom: 0, left: 0 } },
});
