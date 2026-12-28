import { Glyph } from '../../ui/Glyph';
import type { SelectOption } from '../../ui/Select';

/** What can be pressed in the drawing as a list, for who does not press it. */
export function PieceList({ label, options, onPick }: { label: string; options: readonly SelectOption[]; onPick: (value: string) => void }) {
  return (
    <span className="relative inline-flex h-9 min-w-9 flex-none items-center justify-center gap-1.5 rounded-xl bg-ink/6 px-2 text-[13px] font-bold has-focus-visible:outline-2 has-focus-visible:outline-brand pointer-coarse:h-11 pointer-coarse:min-w-11">
      <Glyph name="steps" className="size-[18px]" />
      <span aria-hidden className="max-sm:hidden">
        {label}
      </span>
      <select aria-label={label} title={label} value="" onChange={(e) => e.target.value !== '' && onPick(e.target.value)} className="absolute inset-0 size-full cursor-pointer opacity-0">
        <option value="">{label}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </span>
  );
}
