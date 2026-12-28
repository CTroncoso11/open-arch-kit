import { useEffect, useId, useRef } from 'react';
import { CAPTION } from '../ui/Field';
import { INPUT } from '../ui/TextInput';

interface CopyBoxProps {
  label: string;
  value: string;
  /** Each new value focuses and selects the text, so it can be copied by hand. */
  selectSignal: string | undefined;
}

/** The text to paste in another place, in a read-only box that selects itself at a click. */
export function CopyBox({ label, value, selectSignal }: CopyBoxProps) {
  const id = useId();
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (selectSignal === undefined) return;
    ref.current?.focus();
    ref.current?.select();
  }, [selectSignal]);
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className={CAPTION}>
        {label}
      </label>
      <textarea
        id={id}
        ref={ref}
        readOnly
        rows={3}
        value={value}
        onFocus={(e) => e.currentTarget.select()}
        className={`${INPUT} min-h-[58px] resize-none py-1 font-mono text-xs break-all`}
      />
    </div>
  );
}
