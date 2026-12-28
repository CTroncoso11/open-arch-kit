import type { ReactNode } from 'react';
import type { Json } from 'oak-format/engine/model/model.js';
import { TOUCH_TARGET } from '../ui/Button';
import { CAPTION, CaptionLine } from '../ui/Field';

export const oneOf = <V extends string>(options: Readonly<Record<V, string>>, v: Json | undefined): V | undefined =>
  typeof v === 'string' && Object.hasOwn(options, v) ? (v as V) : undefined;

export function Row({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <div className="col-span-2 flex min-w-0 flex-col gap-1">
      <CaptionLine note={note}>
        <span className={CAPTION}>{title}</span>
      </CaptionLine>
      {children}
    </div>
  );
}

interface ToggleGroupProps<V extends string> {
  label: string;
  options: Readonly<Record<V, string>>;
  glyph: (v: V) => ReactNode;
  value: V | undefined;
  /** True when `value` comes from a style: drawn lighter, and pressing it makes it the element's own. */
  implied?: boolean;
  onChange: (next: V | undefined) => void;
  /** Writes each option's name under its drawing. */
  captions?: boolean;
}

/** Buttons side by side; pressing the active one again clears the field. */
export function ToggleGroup<V extends string>({ label, options, glyph, value, implied = false, onChange, captions = false }: ToggleGroupProps<V>) {
  return (
    <div role="group" aria-label={label} className="flex min-w-0 rounded border border-line bg-white p-0.5">
      {(Object.keys(options) as V[]).map((v) => {
        const on = v === value;
        return (
          <button
            key={v}
            type="button"
            aria-label={`${label}: ${options[v].toLowerCase()}`}
            aria-pressed={on}
            title={options[v]}
            onClick={() => onChange(on && !implied ? undefined : v)}
            className={`flex min-w-0 flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-sm px-1 focus-visible:outline-2 focus-visible:outline-brand ${captions ? 'py-1 text-[10px] leading-3' : 'py-1.5'} ${TOUCH_TARGET} ${on ? (implied ? 'bg-soft text-blue ring-1 ring-line' : 'bg-action text-on-action') : 'text-muted hover:bg-soft hover:text-blue'}`}
          >
            {glyph(v)}
            {captions && <span className="max-w-full truncate">{options[v]}</span>}
          </button>
        );
      })}
    </div>
  );
}
