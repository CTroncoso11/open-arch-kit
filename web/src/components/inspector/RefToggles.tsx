import { inspectorTexts } from '../../../../src/i18n/inspector.ts';

const texts = inspectorTexts();
interface RefTogglesProps {
  id: string;
  label: string;
  options: readonly string[];
  value: readonly string[];
  min?: number;
  max?: number;
  onChange: (next: string[]) => void;
}

/** Pick several ids by toggling chips; with `max`, a new pick drops the oldest one; `min` keeps the last picks on. */
export function RefToggles({ id, label, options, value, min = 0, max, onChange }: RefTogglesProps) {
  const known = [...options, ...value.filter((v) => !options.includes(v))];
  const toggle = (ref: string): void => {
    if (value.includes(ref)) return value.length > min ? onChange(value.filter((v) => v !== ref)) : undefined;
    const next = [...value, ref];
    onChange(max !== undefined && next.length > max ? next.slice(next.length - max) : next);
  };
  if (known.length === 0) return <p className="text-xs text-muted">{texts.control.noOptions}</p>;
  return (
    <div id={id} role="group" aria-label={label} className="flex max-h-32 flex-wrap gap-1 overflow-auto">
      {known.map((ref) => {
        const on = value.includes(ref);
        return (
          <button
            key={ref}
            type="button"
            aria-pressed={on}
            onClick={() => toggle(ref)}
            className={`cursor-pointer rounded-full border px-2 py-px font-mono text-[11px] ${on ? 'border-action bg-action text-on-action' : 'border-line bg-white text-navy hover:border-steel'}`}
          >
            {ref}
          </button>
        );
      })}
    </div>
  );
}
