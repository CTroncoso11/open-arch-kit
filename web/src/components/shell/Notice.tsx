import { EDGE, useLayout, useUi } from '../../store/ui';
import { Button } from '../ui/Button';
import { aboveDock } from './isles/places';
import { shellTexts } from '../../../../src/i18n/shell.ts';
import { UpdateNotice } from './UpdateNotice';

function LongNotice() {
  const notice = useUi((s) => s.notice);
  const layout = useLayout();
  const viewportHeight = useUi((s) => s.viewportHeight);
  if (!notice) return null;
  const { sheet, insets, roomRight } = layout;
  // Between the islands and the sheet of a phone, and else over the dock.
  const place = sheet > 0 ? { top: insets.top, maxHeight: viewportHeight - insets.top - insets.bottom + EDGE } : { bottom: aboveDock(layout) };
  return (
    <section
      role="status"
      aria-label={notice.title}
      style={{ ...place, right: roomRight }}
      className={`fixed ${sheet > 0 ? 'z-30' : 'z-40'} flex max-h-[40dvh] w-[min(360px,calc(100vw-24px))] animate-grow flex-col overflow-hidden rounded-[18px] border border-[#e6d694] bg-prop-soft text-xs text-[#5e4a00] shadow-isle`}
    >
      <header className="flex items-center gap-2 border-b border-[#e6d694] px-3 py-2">
        <b className="flex-1">{notice.title}</b>
        <Button variant="ghost" className="h-6 px-1.5" aria-label={shellTexts().notice.dismiss} onClick={() => useUi.getState().showNotice(undefined)}>
          ✕
        </Button>
      </header>
      <ul className="min-h-0 list-disc overflow-auto py-2 pr-3 pl-7 leading-normal">
        {notice.items.map((item, i) => (
          <li key={`${i}:${item}`}>{item}</li>
        ))}
      </ul>
    </section>
  );
}

/** What the page says over all the rest, with a diagram open or without one. */
export const Notice = () => (
  <>
    <UpdateNotice />
    <LongNotice />
  </>
);
