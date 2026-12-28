import { PALETTE } from 'oak-format/engine/specs/color.js';
import type { Json, ShapeColor } from 'oak-format/engine/model/model.js';
import { SHAPE_COLORS } from 'oak-format/engine/model/shapes.js';
import { shellTexts } from '../../../../src/i18n/shell.ts';

export const COLOR_LABEL: Record<ShapeColor, string> = shellTexts().colors;

export const asShapeColor = (v: Json | undefined): ShapeColor | undefined => SHAPE_COLORS.find((c) => c === v);

interface ColorSwatchesProps {
  value: ShapeColor | undefined;
  /** Undefined means "remove the key". */
  onChange: (color: ShapeColor | undefined) => void;
  /** Colour drawn when the key is missing; picking it removes the key. */
  fallback?: ShapeColor;
  /** Label of a leading «no colour» swatch that removes the key (for elements without a fallback). */
  none?: string;
  label?: string;
  small?: boolean;
}

export const RING_ON = 'border-navy ring-2 ring-lime';
export const RING_OFF = 'border-white ring-1 ring-line';
export const NONE_BG = 'bg-[linear-gradient(135deg,#fff_44%,#b23a48_44%,#b23a48_56%,#fff_56%)]';

/** With a finger each colour takes 44 px, and what is around the dot is part of it. */
export function swatchClass(small: boolean): string {
  const size = small ? 'size-[18px]' : 'size-6';
  return `${size} relative cursor-pointer rounded-full border-2 pointer-coarse:size-8 pointer-coarse:after:absolute pointer-coarse:after:-inset-2 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand`;
}
/** The room between the colours, where their touch areas do not cover each other. */
export const SWATCH_ROW = 'flex flex-wrap items-center gap-1.5 pointer-coarse:gap-3 pointer-coarse:p-1.5';

export function ColorSwatches({ value, onChange, fallback, none, label = shellTexts().colors.label, small = false }: ColorSwatchesProps) {
  const current = value ?? fallback;
  const base = swatchClass(small);
  return (
    <div role="radiogroup" aria-label={label} className={SWATCH_ROW}>
      {none !== undefined && (
        <button
          type="button"
          role="radio"
          aria-checked={current === undefined}
          aria-label={none}
          title={none}
          onClick={() => onChange(undefined)}
          className={`${base} ${NONE_BG} ${current === undefined ? RING_ON : RING_OFF}`}
        />
      )}
      {SHAPE_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={current === c}
          aria-label={COLOR_LABEL[c]}
          title={COLOR_LABEL[c]}
          onClick={() => onChange(c === fallback ? undefined : c)}
          className={`${base} ${current === c ? RING_ON : RING_OFF}`}
          style={{ background: PALETTE[c] }}
        />
      ))}
    </div>
  );
}
