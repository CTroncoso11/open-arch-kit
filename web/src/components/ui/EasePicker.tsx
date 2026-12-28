import type { ReactNode } from 'react';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { EASES, type Ease, type EaseName } from 'oak-format/engine/model/kinds.js';
import { EASE_TIME_MAX, EASE_TIME_MIN, EASE_VALUE_MAX, EASE_VALUE_MIN } from 'oak-format/engine/model/limits.js';
import { curveOf, type Curve4 } from 'oak-format/engine/scene/easing.js';
import { CAPTION } from './Field';
import { typedNumber } from './NumberSlider';
import { Select } from './Select';
import { TextInput } from './TextInput';

const texts = inspectorTexts().ease;

export type Curve = Exclude<Ease, EaseName>;

const OWN = 'own';
const PARTS = ['x1', 'y1', 'x2', 'y2'] as const;
const NAMES = [...EASES.map((value) => ({ value, label: texts.names[value] })), { value: OWN, label: texts.own }];

const easeNamed = (v: string): EaseName | undefined => EASES.find((name) => name === v);

/** The curve with time to the right and the change upwards; the band is from the start to the end of the change. */
function CurveSample({ curve: [x1, y1, x2, y2] }: { curve: Curve4 }) {
  return (
    <svg role="img" aria-label={texts.sample} viewBox="-6 -46 112 192" preserveAspectRatio="xMidYMid meet" className="h-16 w-11 flex-none rounded border border-line bg-soft text-blue" fill="none" stroke="currentColor">
      <rect x="0" y="0" width="100" height="100" className="fill-white stroke-line" strokeWidth="2" />
      <path d={`M0 100C${x1 * 100} ${100 - y1 * 100} ${x2 * 100} ${100 - y2 * 100} 100 0`} strokeWidth="6" strokeLinecap="round" />
    </svg>
  );
}

interface EasePickerProps {
  /** Of the list, for its caption. */
  id: string;
  label: string;
  value: Ease | undefined;
  /** What a missing value means; picking it removes the key. */
  usual?: EaseName;
  /** Draws the curve in place of the small sample. */
  drawing?: (curve: Curve) => ReactNode;
  onChange: (value: Ease | undefined, typing: boolean) => void;
}

/** How a change arrives to its value: a name, or an own curve with its four numbers. */
export function EasePicker({ id, label, value, usual = 'smooth', drawing, onChange }: EasePickerProps) {
  const own = Array.isArray(value) ? value : undefined;
  const name = value === undefined || Array.isArray(value) ? usual : value;
  /** An own curve starts from the numbers of the name before it. */
  const curve = curveOf(own ?? name);
  const setPart = (at: number, text: string): void => {
    const [min, max] = at % 2 === 0 ? [EASE_TIME_MIN, EASE_TIME_MAX] : [EASE_VALUE_MIN, EASE_VALUE_MAX];
    const n = typedNumber(text, min, max);
    if (n === undefined) return;
    const [x1, y1, x2, y2] = curve;
    onChange([at === 0 ? n : x1, at === 1 ? n : y1, at === 2 ? n : x2, at === 3 ? n : y2], false);
  };
  return (
    <div className="flex min-w-0 items-start gap-2">
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <Select
          id={id}
          value={own ? OWN : name}
          options={NAMES}
          onChange={(v) => {
            const next = easeNamed(v);
            if (next === undefined) onChange([...curve], false);
            else onChange(next === usual ? undefined : next, false);
          }}
        />
        {own && (
          <div role="group" aria-label={`${label}: ${texts.own.toLowerCase()}`} className="grid grid-cols-2 gap-1.5">
            {PARTS.map((part, i) => (
              <label key={part} className="flex min-w-0 flex-col gap-0.5">
                <span className={CAPTION}>{texts.parts[part]}</span>
                <TextInput type="number" mode="blur" min={i % 2 === 0 ? EASE_TIME_MIN : EASE_VALUE_MIN} max={i % 2 === 0 ? EASE_TIME_MAX : EASE_VALUE_MAX} step={0.05} value={String(own[i])} onCommit={(text) => setPart(i, text)} />
              </label>
            ))}
          </div>
        )}
      </div>
      {drawing ? drawing([...curve]) : <CurveSample curve={curve} />}
    </div>
  );
}
