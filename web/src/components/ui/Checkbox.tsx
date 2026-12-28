interface CheckboxProps {
  id?: string;
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  title?: string;
  className?: string;
}

export function Checkbox({ id, label, checked, onChange, title, className = '' }: CheckboxProps) {
  return (
    <label htmlFor={id} title={title} className={`inline-flex cursor-pointer items-center gap-1.5 text-xs whitespace-nowrap select-none pointer-coarse:min-h-11 pointer-coarse:min-w-11 ${className}`}>
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-3.5 accent-action" />
      {label}
    </label>
  );
}
