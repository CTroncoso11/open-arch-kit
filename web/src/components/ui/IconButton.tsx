import type { ButtonProps } from './Button';
import { buttonClass } from './Button';

interface IconButtonProps extends ButtonProps {
  label: string;
}

export function IconButton({ label, variant, active = false, className = '', type = 'button', title, ...rest }: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={title ?? label}
      className={buttonClass(variant, active, `h-7 min-w-7 px-1.5 text-sm ${className}`)}
      {...rest}
    />
  );
}
