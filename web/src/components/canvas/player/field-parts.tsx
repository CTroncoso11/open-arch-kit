import { useId, type ReactNode } from 'react';
import { animationTexts } from 'oak-format/engine/i18n/animation.js';
import { CAPTION, Field } from '../../ui/Field';
import { Select, type SelectOption } from '../../ui/Select';

/* What the fields of all the actions are made of. */

/** Names of the file in a list; one that does not exist stays there, and it is said. */
export function NameField({ label, value, names, labelOf = (name) => name, onChange }: { label: string; value: string; names: readonly string[]; labelOf?: (name: string) => string; onChange: (name: string) => void }) {
  const id = useId();
  const options = [...names.map((name) => ({ value: name, label: labelOf(name) })), ...(names.includes(value) ? [] : [{ value, label: animationTexts().panel.missing(value) }])];
  return (
    <Field label={label} htmlFor={id}>
      <Select id={id} value={value} options={options} onChange={onChange} />
    </Field>
  );
}

/** A list that adds what is chosen and goes back to its first line. */
export function AddFrom({ label, options, onAdd }: { label: string; options: readonly SelectOption[]; onAdd: (value: string) => void }) {
  return (
    <select
      aria-label={label}
      value=""
      disabled={options.length === 0}
      onChange={(e) => e.target.value !== '' && onAdd(e.target.value)}
      className="list-field h-7 min-w-0 flex-1 cursor-pointer rounded border border-line bg-white px-1.5 text-xs text-blue focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-default disabled:text-muted pointer-coarse:min-h-11"
    >
      <option value="">{label}</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={title} className="col-span-2 flex min-w-0 flex-col gap-1.5">
      <span className={CAPTION}>{title}</span>
      {children}
    </div>
  );
}
