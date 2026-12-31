import { useEffect, useRef, type ReactNode } from 'react';

interface DialogProps {
  open: boolean;
  onClose: () => void;
  labelledBy: string;
  className?: string;
  /** On Escape, true when something inside was closed and the dialog stays. */
  onEscape?: () => boolean;
  children: ReactNode;
}

/** A text field the person can type in: a dialog that has one starts there. */
const TEXT_FIELD =
  'input:not([type]):not([readonly]):not(:disabled), input:is([type="text"],[type="search"],[type="email"],[type="url"],[type="password"],[type="number"]):not([readonly]):not(:disabled), textarea:not([readonly]):not(:disabled)';

/**
 * Native modal <dialog> driven by `open`; Esc and the close event both call onClose. On open, focus goes to the element
 * marked `data-autofocus`, else to the first text field (React's autoFocus runs before showModal and is lost), else to
 * what the browser picks. It takes the pointer by itself: the bars it can live in let the clicks go through to the canvas,
 * and a modal with no pointer leaves the whole page stuck.
 */
export function Dialog({ open, onClose, labelledBy, className = 'w-[340px]', onEscape, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      dlg.showModal();
      (dlg.querySelector<HTMLElement>('[data-autofocus]') ?? dlg.querySelector<HTMLElement>(TEXT_FIELD))?.focus();
    }
    if (!open && dlg.open) dlg.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={labelledBy}
      onClose={onClose}
      onCancel={(e) => {
        // A file field also sends `cancel` when its window closes without a choice.
        if (e.target === e.currentTarget && onEscape?.()) e.preventDefault();
      }}
      className={`pointer-events-auto m-auto rounded-lg border bg-white border-line p-0 text-ink shadow-[0_20px_50px_rgba(30,26,22,.25)] backdrop:bg-navy/35 ${className}`}
    >
      {children}
    </dialog>
  );
}
