import { useState, type ReactNode } from 'react';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { RemoveConfirm } from '../styles/RemoveConfirm';
import { useReturnFocus } from '../styles/useReturnFocus';
import type { DataKind } from './kinds';
import { RemoveChip } from './RemoveChip';

interface RemoveDatumProps {
  kind: DataKind;
  name: string;
  /** Where it is in use now. */
  places: () => readonly string[];
  /** Why it cannot go away, not even with its uses. */
  stays?: () => string | undefined;
  /** What happens with what uses it. */
  about?: string;
  onRemove: (isUsed: boolean) => void;
  /** Goes at the start of the same line. */
  children?: ReactNode;
}

/** The end of an editor: the button that deletes what is open. What is in use asks first, in the place of the button. */
export function RemoveDatum({ kind, name, places, stays, about, onRemove, children }: RemoveDatumProps) {
  const t = inspectorTexts().styles;
  const [isAsking, setAsking] = useState(false);
  const used = isAsking ? places() : [];
  const button = useReturnFocus(used.length > 0);
  if (used.length > 0)
    return (
      <RemoveConfirm
        name={t.datum[kind](name)}
        places={used}
        about={about}
        stays={stays?.()}
        action={kind === 'table' ? t.removeTable : t.removeAnyway}
        onRemove={() => onRemove(true)}
        onCancel={() => setAsking(false)}
      />
    );
  return (
    <div className="flex items-center gap-1.5">
      {children}
      <RemoveChip ref={button} name={name} onClick={() => (places().length > 0 ? setAsking(true) : onRemove(false))} />
    </div>
  );
}
