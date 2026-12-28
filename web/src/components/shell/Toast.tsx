import { useEffect, useState } from 'react';
import { useUi, type ToastTone } from '../../store/ui';
import { Glyph } from '../ui/Glyph';
import { useToastPlace } from './isles/places';

/** The text stays while the toast fades out, then leaves the live region. */
const FADE_MS = 200;

const TONES: Record<ToastTone, string> = { info: 'bg-navy text-white', good: 'bg-ok-soft text-ok-ink', bad: 'bg-risk-soft text-risk' };
const OVER_DOCK = 'max-w-[calc(100vw-24px)] rounded-[16px_16px_16px_5px] py-2.5 text-center text-[13px]';
/** As tall as the island whose place it takes, and beside the other one. */
const OVER_NAME = 'min-h-[52px] max-w-[calc(100vw-136px)] rounded-[18px_18px_18px_6px] py-2 text-[14px] leading-5 font-bold pointer-coarse:min-h-14';
const GLYPHS = { good: 'check', bad: 'notice' } as const;

export function Toast() {
  const toast = useUi((s) => s.toast);
  const [text, setText] = useState('');
  if (toast && toast !== text) setText(toast);
  useEffect(() => {
    if (toast) return;
    const timer = setTimeout(() => setText(''), FADE_MS);
    return () => clearTimeout(timer);
  }, [toast]);
  const tone = useUi((s) => s.toastTone);
  const action = useUi((s) => (s.toast === undefined ? undefined : s.toastAction));
  const place = useToastPlace();
  const isAtTop = place.top !== undefined;
  const act = (): void => {
    useUi.setState({ toast: undefined });
    action?.run();
  };
  return (
    <div
      role="status"
      aria-live="polite"
      style={place}
      className={`pointer-events-none fixed z-50 flex w-max -translate-x-1/2 items-center px-4 shadow-isle transition-[opacity,translate,bottom] duration-[260ms] ease-grow ${isAtTop ? OVER_NAME : OVER_DOCK} ${TONES[tone]} ${toast ? 'translate-y-0 opacity-100' : 'translate-y-3 opacity-0'}`}
    >
      {tone !== 'info' && <Glyph name={GLYPHS[tone]} className="mr-2 size-[18px]" />}
      <span className="min-w-0">{text}</span>
      {action && (
        <button type="button" onClick={act} className="pointer-events-auto ml-2.5 cursor-pointer rounded-sm font-bold underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current pointer-coarse:-my-3 pointer-coarse:min-h-11">
          {action.label}
        </button>
      )}
    </div>
  );
}
