import { useLayoutEffect, useState, type RefCallback } from 'react';
import { errorText } from '../../api/errors';
import { downloadDocument } from '../../export/actions';
import { KEYS, readTab, writeTab } from '../../store/browser-storage';
import { EDGE, useLayout, useUi } from '../../store/ui';
import { useMode } from '../../sync/mode';
import { noticeClass } from '../shell/isles/places';
import { Glyph } from '../ui/Glyph';
import { daysLeft, signInToKeep, useCloud } from './state';
import { collabTexts } from '../../../../src/i18n/collab.ts';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import { noticeTexts } from '../../../../src/i18n/isle-notices.ts';

const ACTION = 'cursor-pointer rounded-md font-bold underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand pointer-coarse:min-h-11';

const FOLDED_KEY = KEYS.expiryFolded;

/** Tells the canvas what the notice takes under the top islands, so the drawing fits in the rest. On a desktop it is beside them. */
function useBannerRoom(): RefCallback<HTMLElement> {
  const { device } = useLayout();
  const [element, setElement] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!element || device === 'desktop') return;
    const measure = (): void => {
      useUi.setState({ banner: element.offsetHeight === 0 ? 0 : element.offsetHeight + EDGE });
    };
    measure();
    const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : undefined;
    watch?.observe(element);
    return () => {
      watch?.disconnect();
      useUi.setState({ banner: 0 });
    };
  }, [element, device]);
  return setElement;
}

/** A guest's document is deleted after a few days: say when; its owner can keep it with Google, or download a copy. Phones can fold it for this session. */
export function ExpiryBanner() {
  const doc = useCloud((s) => s.current);
  const google = useMode((s) => s.google);
  const { mobile } = useLayout();
  const [isFolded, setFolded] = useState(() => readTab(FOLDED_KEY) !== undefined);
  const room = useBannerRoom();
  if (!doc?.expiresAt) return null;
  const days = daysLeft(doc.expiresAt);
  const t = collabTexts().expiry;
  const short = noticeTexts();
  const when = days === 0 ? t.today : t.inDays(days);
  const owner = doc.role === 'owner';
  const hint = owner ? (google ? undefined : t.download) : t.onlyOwner;
  const full = [owner ? t.owner(when) : t.shared(when), hint].filter(Boolean).join(' · ');
  const fold = (folded: boolean): void => {
    writeTab(FOLDED_KEY, folded ? '1' : undefined);
    setFolded(folded);
  };
  const download = (): void => {
    try {
      downloadDocument('json');
    } catch (err) {
      useUi.getState().notify(panelTexts().export.failed(errorText(err)), 'bad');
    }
  };

  if (mobile && isFolded) {
    return (
      <button ref={room} type="button" aria-label={short.show} data-tip={full} onClick={() => fold(false)} className={noticeClass('warn', 'order-6 size-11 cursor-pointer !px-0 focus-visible:outline-2 focus-visible:outline-brand')}>
        <Glyph name="notice" />
      </button>
    );
  }
  return (
    <div ref={room} role="note" data-tip={full} className={noticeClass('warn', 'order-6')}>
      <span className="sr-only">{full}</span>
      <span aria-hidden>{short.deletedIn(when)}</span>
      {owner && (
        <button type="button" aria-label={google ? t.signInToKeep : collabTexts().common.downloadCopyJson} onClick={google ? () => signInToKeep(doc.id) : download} className={ACTION}>
          {google ? short.signInToKeep : collabTexts().common.downloadCopy}
        </button>
      )}
      {mobile && (
        <button type="button" aria-label={short.hide} onClick={() => fold(true)} className={`${ACTION} -mr-2 min-w-11 no-underline`}>
          <Glyph name="close" className="size-4" />
        </button>
      )}
    </div>
  );
}
