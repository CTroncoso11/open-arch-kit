import { useEffect, useRef } from 'react';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { Button } from '../ui/Button';

const texts = inspectorTexts().styles;
const PLACES_SHOWN = 6;

interface RemoveConfirmProps {
  name: string;
  places: readonly string[];
  /** What happens with what uses it. */
  about?: string | undefined;
  /** Why it cannot go away: then there is only the way back. */
  stays?: string | undefined;
  /** What the button that deletes says. */
  action?: string;
  onRemove: () => void;
  onCancel: () => void;
}

/** Says where a style, a colour or a datum is in use before it goes away from there too. */
export function RemoveConfirm({ name, places, about, stays, action = texts.removeAnyway, onRemove, onCancel }: RemoveConfirmProps) {
  const box = useRef<HTMLDivElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const more = places.length - PLACES_SHOWN;
  const note = stays ?? about;
  const shown = places.slice(0, PLACES_SHOWN).join(', ');
  const isUsed = places.length > 0 || note === undefined;
  useEffect(() => {
    cancel.current?.focus({ preventScroll: true });
    box.current?.scrollIntoView({ block: 'nearest' });
    // A question taller than the panel has its buttons in sight.
    cancel.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  return (
    <div
      ref={box}
      role="group"
      aria-label={isUsed ? `${texts.inUse(name, places.length)} ${shown}` : `${name}: ${note}`}
      className="flex scroll-my-2 flex-col gap-2 rounded-[13px] bg-risk-soft p-2.5 text-xs leading-[1.5] text-ink"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }}
    >
      {/* On a phone the panel can be low: many places leave room for the buttons. */}
      {isUsed && (
        <p className={`m-0 break-words ${note === undefined ? 'pointer-coarse:line-clamp-4' : 'pointer-coarse:line-clamp-3'}`}>
          {texts.inUse(name, places.length)} <b>{shown}</b>
          {more > 0 && ` ${texts.more(more)}`}
        </p>
      )}
      {note !== undefined && <p className="m-0 break-words">{note}</p>}
      <div className="flex flex-wrap gap-1.5">
        {stays === undefined && (
          <Button variant="danger" onClick={onRemove}>
            {action}
          </Button>
        )}
        <Button ref={cancel} onClick={onCancel}>
          {texts.cancel}
        </Button>
      </div>
    </div>
  );
}
