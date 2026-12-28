import type { ReactNode } from 'react';

interface TileOption<T extends string> {
  id: T;
  label: string;
  mark: ReactNode;
  /** A small sign after the label, with its words for screen readers. */
  extra?: ReactNode;
}

interface TilesProps<T extends string> {
  name: string;
  options: readonly TileOption<T>[];
  value: T;
  onPick: (id: T) => void;
}

/** One choice among a few known things, each with its mark: radio buttons that look like tiles. */
export function Tiles<T extends string>({ name, options, value, onPick }: TilesProps<T>) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {options.map(({ id, label, mark, extra }) => {
        const on = id === value;
        return (
          <label
            key={id}
            className={`relative flex min-h-[62px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-md border px-1.5 py-2 text-center text-xs leading-tight transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-1 has-focus-visible:outline-brand ${on ? 'border-action bg-soft font-bold text-navy shadow-[inset_0_0_0_1px_var(--color-action)]' : 'border-line text-blue hover:border-steel hover:bg-soft'}`}
          >
            <input type="radio" name={name} value={id} checked={on} onChange={() => onPick(id)} className="sr-only" />
            {mark}
            <span>{label}</span>
            {extra}
          </label>
        );
      })}
    </div>
  );
}
