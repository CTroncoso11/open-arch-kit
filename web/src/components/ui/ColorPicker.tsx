import { useId } from 'react';
import { alphaOf, isHexColor, isSeeThrough, longHex, opaqueHex, withAlpha } from 'oak-format/engine/specs/color.js';
import { AlphaBar, sampleOf } from './AlphaBar';
import { NONE_BG, RING_OFF, RING_ON, SWATCH_ROW, swatchClass } from './ColorSwatches';
import type { Swatch } from './palette';
import { TextInput } from './TextInput';
import { usePacedColor } from './usePacedColor';
import { shellTexts } from '../../../../src/i18n/shell.ts';

interface ColorPickerProps {
  /** A swatch value or a free colour; undefined means the key is missing. */
  value: string | undefined;
  /** `typing` is true while the native picker is dragged, so the edits coalesce into one undo step. */
  onChange: (value: string | undefined, typing: boolean) => void;
  swatches: readonly Swatch[];
  /** Label of a leading swatch that removes the key. */
  none?: string;
  /** Swatch value drawn when the key is missing; picking it removes the key. */
  fallback?: string;
  label?: string;
  /** The colour can let see what is under it. */
  alpha?: boolean;
}

const RAINBOW = 'bg-[conic-gradient(#b23a48,#b07d00,#3e8a2c,#2f6db5,#7c3aed,#b23a48)]';

/** Palette quick picks plus any colour: a native colour well, a hex box and, with `alpha`, how much it covers. Invalid hex text is ignored. */
export function ColorPicker({ value: saved, onChange, swatches, none, fallback, label = shellTexts().colors.label, alpha = false }: ColorPickerProps) {
  const id = useId();
  const paced = usePacedColor((hex) => onChange(hex, true));
  const value = paced.held ?? saved;
  const base = swatchClass(false);
  const known = swatches.find((s) => s.value === (value ?? fallback));
  const custom = value !== undefined && !known && isHexColor(value) ? longHex(value) : undefined;
  const seen = longHex(known?.hex ?? custom ?? '');
  const shown = alpha ? seen : opaqueHex(seen);
  const commitText = (raw: string): void => {
    const text = raw.trim();
    if (text === '') onChange(undefined, false);
    else {
      const hex = text.startsWith('#') ? text : `#${text}`;
      if (isHexColor(hex) && (alpha || !isSeeThrough(hex))) onChange(hex.toLowerCase(), false);
    }
  };
  return (
    <div className="flex flex-col gap-1.5">
      <div role="radiogroup" aria-label={label} className={SWATCH_ROW}>
        {none !== undefined && (
          <button
            type="button"
            role="radio"
            aria-checked={value === undefined}
            aria-label={none}
            title={none}
            onClick={() => onChange(undefined, false)}
            className={`${base} ${NONE_BG} ${value === undefined ? RING_ON : RING_OFF}`}
          />
        )}
        {swatches.map((s) => (
          <button
            key={s.value}
            type="button"
            role="radio"
            aria-checked={known === s}
            aria-label={s.label}
            title={s.label}
            onClick={() => onChange(s.value === fallback ? undefined : s.value, false)}
            className={`${base} ${known === s ? RING_ON : RING_OFF}`}
            style={{ background: sampleOf(alpha ? s.hex : opaqueHex(s.hex)) }}
          />
        ))}
        <label
          title={shellTexts().colors.custom}
          className={`${base} ${custom ? RING_ON : RING_OFF} ${custom ? '' : RAINBOW}`}
          style={custom ? { background: sampleOf(custom) } : undefined}
        >
          <input
            type="color"
            aria-label={shellTexts().colors.custom}
            value={opaqueHex(shown) || '#2f6db5'}
            onChange={(e) => paced.put(alpha && shown ? withAlpha(e.target.value, alphaOf(shown)) : e.target.value)}
            className="absolute inset-0 cursor-pointer opacity-0 pointer-coarse:-inset-2 pointer-coarse:size-11"
          />
        </label>
      </div>
      <TextInput id={id} aria-label={shellTexts().colors.hex(label)} mode="blur" mono placeholder={alpha ? '#rrggbbaa' : '#rrggbb'} maxLength={alpha ? 9 : 7} value={shown} onCommit={commitText} className={alpha ? 'w-28' : 'w-24'} />
      {alpha && shown && <AlphaBar label={label} hex={shown} onChange={paced.put} />}
    </div>
  );
}
