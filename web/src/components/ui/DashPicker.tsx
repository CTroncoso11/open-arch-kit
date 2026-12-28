import { useId, useState } from 'react';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { DASH_MAX, DASH_MIN, DASH_PARTS_MAX, DASH_PARTS_MIN } from 'oak-format/engine/model/limits.js';
import { isDash } from 'oak-format/engine/model/look/table.js';
import { TOUCH_TARGET } from './Button';
import { TextInput } from './TextInput';

const texts = inspectorTexts().dash;

type Pattern = keyof typeof texts.patterns;
/** Ready patterns: lengths of the lines and the gaps, in turns. */
const PATTERNS: Readonly<Record<Pattern, readonly number[]>> = { long: [14, 6], short: [6, 4], points: [1, 4], mixed: [12, 4, 2, 4] };
const PATTERN_NAMES = Object.keys(PATTERNS) as Pattern[];

const sameDash = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((part, i) => part === b[i]);

/** The numbers a person wrote, with spaces, commas or semicolons between them. */
function dashFrom(text: string): number[] | undefined {
  const parts = text.split(/[\s,;]+/).filter(Boolean).map(Number);
  return isDash(parts) ? parts : undefined;
}

function DashLine({ dash }: { dash: readonly number[] | undefined }) {
  return (
    <svg viewBox="0 0 56 8" preserveAspectRatio="xMinYMid slice" className="h-2 w-full" aria-hidden="true" stroke="currentColor" strokeWidth="2">
      <path d="M0 4H400" strokeDasharray={dash?.join(' ')} />
    </svg>
  );
}

interface DashPickerProps {
  /** Of the box with the numbers, for its caption. */
  id: string;
  label: string;
  value: readonly number[] | undefined;
  /** The value comes from another place: drawn lighter, and pressing it makes it the own one. */
  implied?: boolean;
  onChange: (value: number[] | undefined, typing: boolean) => void;
}

/** The pattern of a line: a ready one, or any lengths. Pressing the active one, or an empty box, removes the key. */
export function DashPicker({ id, label, value, implied = false, onChange }: DashPickerProps) {
  const [wrong, setWrong] = useState(false);
  const says = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div role="group" aria-label={label} className="flex min-w-0 rounded border border-line bg-white p-0.5">
        {PATTERN_NAMES.map((name) => {
          const pattern = PATTERNS[name];
          const on = value !== undefined && sameDash(value, pattern);
          return (
            <button
              key={name}
              type="button"
              aria-label={`${label}: ${texts.patterns[name].toLowerCase()}`}
              aria-pressed={on}
              title={texts.patterns[name]}
              onClick={() => {
                setWrong(false);
                onChange(on && !implied ? undefined : [...pattern], false);
              }}
              className={`flex min-w-0 flex-1 cursor-pointer items-center justify-center rounded-sm px-1.5 py-2 focus-visible:outline-2 focus-visible:outline-brand ${TOUCH_TARGET} ${on ? (implied ? 'bg-soft text-blue ring-1 ring-line' : 'bg-action text-on-action') : 'text-muted hover:bg-soft hover:text-blue'}`}
            >
              <DashLine dash={pattern} />
            </button>
          );
        })}
      </div>
      <TextInput
        id={id}
        mode="blur"
        mono
        inputMode="decimal"
        title={texts.ownHint}
        placeholder={texts.own}
        value={value?.join(' ') ?? ''}
        aria-invalid={wrong}
        aria-describedby={wrong ? says : undefined}
        onDraft={() => setWrong(false)}
        onCommit={(text) => {
          const dash = dashFrom(text);
          const empty = text.trim() === '';
          setWrong(!empty && dash === undefined);
          if (empty || dash) onChange(dash, false);
        }}
      />
      {value && (
        <div data-sample="dash" className="rounded border border-line bg-soft px-2 py-1.5 text-blue">
          <DashLine dash={value} />
        </div>
      )}
      {wrong && (
        <p id={says} role="alert" className="m-0 text-[11px] leading-4 text-risk">
          {texts.problem(`${DASH_PARTS_MIN}-${DASH_PARTS_MAX}`, DASH_MIN, DASH_MAX)}
        </p>
      )}
    </div>
  );
}
