import { communityTexts } from '../../../../src/i18n/community.ts';
import { useCloud } from '../cloud/state';
import { useUi } from '../../store/ui';
import { noticeClass } from '../shell/isles/places';
import { Button } from '../ui/Button';
import { restorePackageTry, useTry } from './package-actions';

/** The strip that remembers the diagram is only trying a package, with the one button that puts it back. */
export function TryBanner() {
  const active = useTry((s) => s.active);
  const current = useCloud((s) => s.current?.id);
  if (!active || active.docId !== current) return null;
  const t = communityTexts();
  const back = (): void => {
    if (restorePackageTry()) useUi.getState().notify(t.package.tryRestored);
  };
  return (
    <div role="status" className={noticeClass('note', 'order-0')}>
      <span>{t.package.trying(active.label)}</span>
      <Button variant="primary" className="rounded-full" onClick={back}>
        {t.package.tryBack}
      </Button>
    </div>
  );
}
