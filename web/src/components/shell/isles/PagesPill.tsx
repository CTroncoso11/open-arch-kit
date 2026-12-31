import { useId, useLayoutEffect, useRef, useState } from 'react';
import { pagesOf } from 'oak-format/engine/model/pages.js';
import { useDoc, useFileDoc } from '../../../store/doc';
import { usePopup } from '../../../store/popup';
import { usePreview } from '../../../store/preview';
import { useUi, type Device } from '../../../store/ui';
import { Isle } from '../../ui/Isle';
import { describeMeta } from '../kinds';
import { PagePopups, PageSwitch } from '../pages/PageSwitch';
import { asPages } from '../../../../../src/model/one-page.ts';
import { islesTexts } from '../../../../../src/i18n/isles.ts';
import { usePlayer } from '../../canvas/player/store';
import { PILL_ON_PHONE, pillBottom, usePillLayout } from './places';

/** What the zoom pill takes at the right, and what half of the dock takes from the middle. */
const ZOOM_ROOM: Record<Device, number> = { desktop: 268, tablet: 268, mobile: 148 };
const HALF_DOCK: Record<Device, number> = { desktop: 320, tablet: 165, mobile: 0 };
/** The player is wider than the tools. */
const HALF_PLAYER = 430;

/** The count of the drawing without the size of the page, which stays in its hint. Cut to the second line, or wider than the pill, it is left only for screen readers, so the pill closes on the pages. */
function Count({ room }: { room: string }) {
  const meta = usePreview((s) => s.meta);
  const line = useRef<HTMLParagraphElement>(null);
  const [cut, setCut] = useState<string>();
  const full = meta && describeMeta(meta);
  const key = `${room} ${full}`;
  const isCut = cut === key;
  useLayoutEffect(() => {
    const el = line.current;
    if (!isCut && el && (el.offsetTop > el.offsetHeight / 2 || el.offsetWidth > (el.parentElement?.clientWidth ?? Infinity))) setCut(key);
  });
  if (!full) return null;
  return (
    <p ref={line} aria-live="polite" data-tip={full} className={`m-0 flex h-10 flex-none items-center px-2.5 font-mono text-xs whitespace-nowrap text-muted ${isCut ? 'sr-only' : ''}`}>
      {full.split(' · ').slice(0, -1).join(', ')}
    </p>
  );
}

/** Bottom left: the page on the canvas, the way to the others, and how much the drawing has. */
export function PagesPill() {
  const doc = useFileDoc();
  const hasMeta = usePreview((s) => s.meta !== undefined);
  const layout = usePillLayout();
  const isPlaying = usePlayer((s) => s.preset !== undefined);
  const viewport = useUi((s) => s.viewport);
  const page = useDoc((s) => s.page);
  const popup = usePopup('pages');
  const listId = useId();
  const [adding, setAdding] = useState(false);
  const { device, mobile, raised, roomLeft, roomRight } = layout;
  const hasPages = doc !== undefined;
  const hasCount = device === 'desktop' && hasMeta;
  if (!hasPages && !hasCount) return null;

  const pageNames = hasPages ? pagesOf(asPages(doc)).map((p) => p.name).join() : '';
  const room = `100% - ${roomLeft + roomRight}px`;
  const maxWidth = raised ? `calc(${room} - ${ZOOM_ROOM[device]}px)` : `calc((${room}) / 2 - ${isPlaying ? HALF_PLAYER : HALF_DOCK[device]}px)`;
  return (
    <div
      ref={popup.root}
      style={{ bottom: pillBottom(layout), maxWidth }}
      className={`pointer-events-none absolute left-[var(--room-left)] z-30 flex transition-[bottom,left,max-width] duration-500 ease-grow ${mobile ? PILL_ON_PHONE : ''}`}
    >
      {/* What does not fit in the first line is cut: the count goes first, and with no pages the pill goes with it. */}
      <Isle role="group" label={islesTexts().zones.pages} className="h-[52px] max-w-full animate-grow [&:not(:has(>:not(.sr-only)))]:opacity-0 flex-wrap content-start overflow-hidden pointer-coarse:h-14">
        {hasPages && <PageSwitch popup={popup} listId={listId} narrow={mobile} onAdd={() => setAdding(true)} />}
        {hasCount && <Count room={`${viewport} ${maxWidth} ${page} ${pageNames}`} />}
      </Isle>
      {hasPages && <PagePopups popup={popup} listId={listId} adding={adding} setAdding={setAdding} />}
    </div>
  );
}
