import { useState } from 'react';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { usesOf } from '../../../../src/model/look/edit.ts';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { alphaOf, isSeeThrough, opaqueHex, withAlpha } from 'oak-format/engine/specs/color.js';
import { runUi } from '../../commands/run';
import { useUi } from '../../store/ui';
import { AlphaBar, sampleOf } from '../ui/AlphaBar';
import { RING_OFF, swatchClass } from '../ui/ColorSwatches';
import { TextInput } from '../ui/TextInput';
import { usePacedColor } from '../ui/usePacedColor';
import { lookNameFrom, placesOf, type PanelLevel } from './look';
import { useRemoval } from './useRemoval';

const texts = inspectorTexts().styles;

interface ColorWellProps {
  label: string;
  value: string;
  onChange: (hex: string) => void;
  onFocus?: () => void;
}

/** A colour as a round button that opens the picker of the system. It keeps how much the colour covers. */
export function ColorWell({ label, value: saved, onChange, onFocus }: ColorWellProps) {
  const paced = usePacedColor(onChange);
  const value = paced.held ?? saved;
  return (
    <label title={label} className={`${swatchClass(false)} ${RING_OFF} flex-none focus-within:outline-2 focus-within:outline-brand`} style={{ background: sampleOf(value) }}>
      <input type="color" aria-label={label} value={opaqueHex(value.toLowerCase())} onFocus={onFocus} onChange={(e) => paced.put(withAlpha(e.target.value, alphaOf(value)))} className="absolute inset-0 cursor-pointer opacity-0 pointer-coarse:-inset-2 pointer-coarse:size-11" />
    </label>
  );
}

/** How much a named colour covers, paced as its well. */
function ColorCover({ label, value, onChange }: Omit<ColorWellProps, 'onFocus'>) {
  const paced = usePacedColor(onChange);
  return <AlphaBar label={label} hex={paced.held ?? value} onChange={paced.put} />;
}

/** The named colours of one level: change one here and it changes in every place that names it. */
export function ColorList({ file, level, title, paged }: { file: JsonObject; level: PanelLevel; title: string; paged: boolean }) {
  const [active, setActive] = useState<string>();
  const removal = useRemoval({ kind: 'colors', file, level, paged });
  const place = paged ? { level: level.level } : {};
  const rename = (name: string, typed: string): void => {
    const to = lookNameFrom(typed);
    if (to === undefined) return useUi.getState().notify(texts.badName, 'bad');
    runUi('style_rule', { action: 'rename_color', name, to, ...place });
  };
  const paint = (name: string) => (value: string): void => void runUi('style_rule', { action: 'set_color', name, value, ...place }, { mode: 'coalesce' });
  return (
    <ul aria-label={title} className="m-0 flex list-none flex-col gap-1.5 p-0">
      {Object.entries(level.colors).map(([name, hex]) => (
        <li key={name} className="flex flex-col gap-1.5">
          <div className="flex min-w-0 items-center gap-2">
            <ColorWell label={texts.colorValue(name)} value={hex} onFocus={() => setActive(name)} onChange={paint(name)} />
            <TextInput mode="blur" aria-label={texts.rename(name)} title={texts.renameHint} maxLength={40} value={name} onCommit={(typed) => rename(name, typed)} className="flex-1" />
            <span className="flex-none text-[11px] text-muted">{texts.places(placesOf(file, usesOf(file, level.place.at, 'colors', name)).length)}</span>
            {removal.button(name)}
          </div>
          {(active === name || isSeeThrough(hex)) && <ColorCover label={name} value={hex} onChange={paint(name)} />}
          {removal.question(name)}
        </li>
      ))}
    </ul>
  );
}
