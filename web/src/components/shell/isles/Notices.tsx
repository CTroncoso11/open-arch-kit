import { useDoc } from '../../../store/doc';
import { EDGE, ISLE, useLayout, useUi } from '../../../store/ui';
import { ErrorBanner, NoticeBanner } from '../../canvas/CanvasOverlays';
import { Button } from '../../ui/Button';
import { ReadOnlyBanner } from '../ReadOnlyBanner';
import { islesTexts } from '../../../../../src/i18n/isles.ts';
import { shellTexts } from '../../../../../src/i18n/shell.ts';
import { noticeClass, NoticeSlot } from './places';

/** What each top island takes from its side of the free room, with the gap to the notices. */
const ISLAND_ROOM = 308;
/** Narrower than this, the notices go under the islands. */
const MIN_BETWEEN = 320;

/** Only while the code panel is hidden: the panel has its own. */
function ConflictBanner() {
  const conflict = useDoc((s) => s.diskConflict);
  const resolve = useDoc((s) => s.resolveConflict);
  const isCodeHidden = useLayout().code === 'hidden';
  if (!conflict || !isCodeHidden) return null;
  const t = shellTexts().toolbar;
  return (
    <div role="alert" className={noticeClass('warn')}>
      <span>{t.conflict}</span>
      <Button className="rounded-full" onClick={() => void resolve('disk')}>
        {t.reloadDisk}
      </Button>
      <Button className="rounded-full" onClick={() => void resolve('mine')}>
        {t.keepMine}
      </Button>
    </div>
  );
}

const ROW = 'flex max-w-full justify-center empty:hidden';

/** What there is no room for beside a panel of a phone: it is there again when the panel closes. */
const ONLY_URGENT = '[&_[role=note]]:hidden';

/** Every notice about the open diagram, in one stack at the top: what stops you comes first (`order-*`). */
export function Notices() {
  const layout = useLayout();
  const viewport = useUi((s) => s.viewport);
  const left = layout.roomLeft + ISLAND_ROOM;
  const right = layout.roomRight + ISLAND_ROOM;
  const isBetween = layout.device === 'desktop' && viewport - left - right >= MIN_BETWEEN;
  const place = isBetween ? { top: EDGE, left, right } : { top: EDGE + ISLE + EDGE, left: layout.roomLeft, right: layout.roomRight };

  return (
    <div role="group" aria-label={islesTexts().zones.notices} style={place} className="pointer-events-none absolute z-30 transition-[top,left,right] duration-500 ease-grow">
      <div
        data-isle
        className={`pointer-events-none -mt-2 flex max-h-[50dvh] flex-col items-center gap-2 overflow-y-auto px-6 pt-2 pb-9 max-sm:-mx-2.5 max-sm:px-2.5 ${layout.hasPanel ? ONLY_URGENT : ''}`}
      >
        <NoticeSlot />
        <div className={`order-2 ${ROW}`}>
          <ConflictBanner />
        </div>
        <div className={`order-3 ${ROW}`}>
          <ErrorBanner stacked />
        </div>
        <div className={`order-4 ${ROW}`}>
          <ReadOnlyBanner />
        </div>
        <div className={`order-5 ${ROW}`}>
          <NoticeBanner />
        </div>
      </div>
    </div>
  );
}
