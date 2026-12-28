import type { Ref } from 'react';
import { alphaOf, isHexColor, isSeeThrough, longHex, opaqueHex, withAlpha } from 'oak-format/engine/specs/color.js';
import { codeColorTexts } from '../../../../../src/i18n/code-color.ts';
import { shellTexts } from '../../../../../src/i18n/shell.ts';
import { AlphaBar, sampleOf } from '../../ui/AlphaBar';
import { Button } from '../../ui/Button';
import { RING_OFF, RING_ON, SWATCH_ROW, swatchClass } from '../../ui/ColorSwatches';
import { ColorWheel } from '../../ui/ColorWheel';
import { NAMED_SWATCHES, STROKE_SWATCHES, type Swatch } from '../../ui/palette';
import { Segmented } from '../../ui/Segmented';
import { TextInput } from '../../ui/TextInput';
import { usePacedColor } from '../../ui/usePacedColor';

const HERE = 'here';
const ALL = 'all';

/** A colour of the file by its name, and whether the change is for all that use it. */
export interface ColorScope {
  name: string;
  uses: number;
  isAll: boolean;
}

export interface ColorCardProps {
  /** As it is written: a hex or a name. */
  value: string;
  hex: string;
  /** The colour that the text had when the card opened. */
  before: string;
  colors: Readonly<Record<string, string>>;
  takesAlpha: boolean;
  takesNames: boolean;
  scope?: ColorScope;
  onScope: (isAll: boolean) => void;
  /** While it moves, some times a second. */
  onChange: (value: string) => void;
  onBack: () => void;
  /** Missing where a colour cannot have a name of its own. */
  onSave?: (hex: string) => void;
  onDone: () => void;
  cardRef?: Ref<HTMLDivElement>;
  className?: string;
}

function SwatchDot({ swatch: { value, hex, label }, isOn, onPick }: { swatch: Swatch; isOn: boolean; onPick: (value: string) => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={isOn}
      aria-label={label}
      title={label}
      onClick={() => onPick(value)}
      className={`${swatchClass(false)} ${isOn ? RING_ON : RING_OFF}`}
      style={{ background: sampleOf(hex) }}
    />
  );
}

/** The colour that is written in the code, to change it by hand and see the drawing change. */
export function ColorCard({ value: written, hex: saved, before, colors, takesAlpha, takesNames, scope, onScope, onChange, onBack, onSave, onDone, cardRef, className = '' }: ColorCardProps) {
  const texts = codeColorTexts();
  const paced = usePacedColor(onChange);
  const value = paced.held ?? written;
  // The name of a colour of the file is only for one place; for all of them its hex changes.
  const isByName = takesNames && !scope?.isAll;
  const own: Swatch[] = Object.entries(colors)
    .filter(([name, hex]) => (takesAlpha || !isSeeThrough(hex)) && !(scope?.isAll && scope.name === name))
    .map(([name, hex]) => ({ value: isByName ? name : longHex(hex), hex, label: name }));
  const palette = isByName ? NAMED_SWATCHES : STROKE_SWATCHES;
  const picked = [...own, ...palette].find((swatch) => swatch.value === value);
  const seen = isHexColor(value) ? longHex(value) : (picked?.hex ?? saved);
  const hex = takesAlpha ? seen : opaqueHex(seen);

  const commit = (raw: string): void => {
    const text = raw.trim();
    const next = text.startsWith('#') ? text : `#${text}`;
    if (isHexColor(next) && (takesAlpha || !isSeeThrough(next))) paced.put(next);
  };
  return (
    <div ref={cardRef} role="dialog" aria-label={texts.title} className={`flex flex-col gap-3 bg-white p-3.5 text-ink pointer-coarse:gap-2 pointer-coarse:pt-0 ${className}`}>
      {scope && (
        <Segmented
          label={texts.where}
          options={[
            { value: ALL, label: texts.everywhere(scope.name, scope.uses) },
            { value: HERE, label: texts.here },
          ]}
          value={scope.isAll ? ALL : HERE}
          onChange={(next) => onScope(next === ALL)}
        />
      )}
      <div className="flex items-center gap-4">
        <ColorWheel hex={hex} onChange={(solid) => paced.put(withAlpha(solid, alphaOf(hex)))} />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div aria-hidden title={texts.beforeAndNow} className="flex h-7 overflow-hidden rounded-[8px_8px_8px_3px] border border-ink/12 pointer-coarse:h-9">
            <i className="flex-1" style={{ background: sampleOf(before) }} />
            <i className="flex-1" style={{ background: sampleOf(hex) }} />
          </div>
          <TextInput aria-label={shellTexts().colors.hex(texts.color)} mode="blur" mono maxLength={takesAlpha ? 9 : 7} value={hex} onCommit={commit} className="pointer-coarse:text-base!" />
        </div>
      </div>
      {takesAlpha && <AlphaBar label={texts.color} hex={hex} onChange={paced.put} />}
      <div role="radiogroup" aria-label={texts.known} className={SWATCH_ROW}>
        {own.map((swatch) => (
          <SwatchDot key={swatch.label} swatch={swatch} isOn={picked === swatch} onPick={paced.put} />
        ))}
        {own.length > 0 && <i aria-hidden className="h-4 w-px flex-none bg-line" />}
        {palette.map((swatch) => (
          <SwatchDot key={swatch.label} swatch={swatch} isOn={picked === swatch} onPick={paced.put} />
        ))}
      </div>
      <div className="flex flex-none items-center gap-1 bg-white pointer-coarse:sticky pointer-coarse:top-0 pointer-coarse:z-[1] pointer-coarse:-order-1 pointer-coarse:-mx-3.5 pointer-coarse:px-3.5 pointer-coarse:py-1">
        <Button variant="ghost" onClick={onBack} className="-ml-2.5">
          {texts.back}
        </Button>
        {onSave && (
          <Button variant="ghost" onClick={() => onSave(hex)}>
            {texts.save}
          </Button>
        )}
        <Button variant="primary" onClick={onDone} className="ml-auto">
          {texts.done}
        </Button>
      </div>
    </div>
  );
}
