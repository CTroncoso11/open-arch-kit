import { PALETTE, tint } from 'oak-format/engine/specs/color.js';
import { SHAPE_COLORS } from 'oak-format/engine/model/shapes.js';
import { COLOR_LABEL } from './ColorSwatches';
import { shellTexts } from '../../../../src/i18n/shell.ts';

/** A quick pick of a colour picker: the value it writes, the colour it shows and its name. */
export interface Swatch {
  value: string;
  hex: string;
  label: string;
}

/** Palette names (`red`): connectors and free shapes keep the enum. */
export const NAMED_SWATCHES: readonly Swatch[] = SHAPE_COLORS.map((c) => ({ value: c, hex: PALETTE[c], label: COLOR_LABEL[c] }));

/** The palette as `#rrggbb`, for node borders. */
export const STROKE_SWATCHES: readonly Swatch[] = SHAPE_COLORS.map((c) => ({ value: PALETTE[c], hex: PALETTE[c], label: COLOR_LABEL[c] }));

/** Light tints of the palette, for node fills that keep dark text readable. */
export const FILL_SWATCHES: readonly Swatch[] = SHAPE_COLORS.map((c) => {
  const hex = tint(PALETTE[c], 0.78);
  return { value: hex, hex, label: shellTexts().colors.light(COLOR_LABEL[c]) };
});

export const SWATCH_SETS = { named: NAMED_SWATCHES, stroke: STROKE_SWATCHES, fill: FILL_SWATCHES } as const;
export type SwatchSet = keyof typeof SWATCH_SETS;
