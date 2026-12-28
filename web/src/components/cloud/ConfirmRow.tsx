import { useEffect, useRef, type ReactNode } from 'react';
import { Button } from '../ui/Button';
import { collabTexts } from '../../../../src/i18n/collab.ts';

interface ConfirmRowProps {
  label: string;
  children: ReactNode;
  confirm: string;
  busy?: boolean;
  danger?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

/** The second step of an action that is hard to take back: the question, «Cancelar» (focused) and the confirm button. */
export function ConfirmRow({ label, children, confirm, busy = false, danger = false, onCancel, onConfirm }: ConfirmRowProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  return (
    <div ref={ref} role="group" aria-label={label} className="flex flex-wrap items-center gap-2">
      <span className="min-w-40 flex-1 text-xs text-navy">{children}</span>
      <div className="ml-auto flex gap-2">
        <Button autoFocus onClick={onCancel}>
          {collabTexts().common.cancel}
        </Button>
        <Button
          variant={danger ? 'danger' : 'primary'}
          aria-disabled={busy}
          onClick={() => {
            if (!busy) onConfirm();
          }}
        >
          {confirm}
        </Button>
      </div>
    </div>
  );
}
