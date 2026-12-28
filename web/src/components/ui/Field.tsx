import type { ReactNode } from 'react';

export const CAPTION = 'text-[10px] font-bold tracking-[.08em] uppercase text-muted';

/** The name of a field, with what there is to say about its value at the other end. */
export function CaptionLine({ note, children }: { note?: ReactNode; children: ReactNode }) {
  return note === undefined ? (
    children
  ) : (
    <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2">
      {children}
      {note}
    </div>
  );
}

interface FieldProps {
  label: string;
  htmlFor: string;
  half?: boolean;
  /** Goes at the end of the line of the label. */
  note?: ReactNode;
  children: ReactNode;
}

export function Field({ label, htmlFor, half = false, note, children }: FieldProps) {
  return (
    <div className={`flex min-w-0 flex-col gap-1 ${half ? 'col-span-1' : 'col-span-2'}`}>
      <CaptionLine note={note}>
        <label htmlFor={htmlFor} className={CAPTION}>
          {label}
        </label>
      </CaptionLine>
      {children}
    </div>
  );
}
