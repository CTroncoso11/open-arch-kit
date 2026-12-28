import type { ReactNode } from 'react';
import { buttonClass, type ButtonVariant } from '../ui/Button';

interface SvgButtonProps {
  /** Says what the button does; without it, what is written on it. */
  label?: string;
  variant?: ButtonVariant;
  multiple?: boolean;
  onFiles: (files: readonly File[]) => void;
  className?: string;
  children: ReactNode;
}

/** A button that asks for .svg files. */
export function SvgButton({ label, variant, multiple = false, onFiles, className = '', children }: SvgButtonProps) {
  return (
    <label
      title={label}
      className={buttonClass(variant, false, `relative h-7 px-2.5 focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-brand has-disabled:cursor-default has-disabled:opacity-50 ${className}`)}
    >
      {children}
      <input
        type="file"
        accept=".svg,image/svg+xml"
        multiple={multiple}
        aria-label={label}
        className="sr-only"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (files.length > 0) onFiles(files);
        }}
      />
    </label>
  );
}
