import { INPUT } from './TextInput';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface SelectProps {
  id?: string;
  /** Name of the list when no `<label>` points to it. */
  label?: string;
  value: string;
  options: readonly SelectOption[];
  blank?: string;
  onChange: (value: string) => void;
  mono?: boolean;
  disabled?: boolean;
  className?: string;
}

export function Select({ id, label, value, options, blank, onChange, mono = false, disabled = false, className = '' }: SelectProps) {
  const known = value === '' || options.some((o) => o.value === value);
  return (
    <select id={id} aria-label={label} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} className={`${INPUT} list-field [&>option]:bg-white ${mono ? 'font-mono text-xs' : ''} ${className}`}>
      {blank !== undefined && <option value="">{blank}</option>}
      {!known && <option value={value}>{value}</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value} disabled={o.disabled}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
