import { useEffect } from 'react';
import { fourPanelTexts } from '../../../../src/i18n/four-panel.ts';
import { useBuild, watchBuild } from '../../store/build';
import { reloadPage } from '../../store/reload';
import { useCurrentFile } from '../../store/workspace';
import { Button } from '../ui/Button';
import { InNotices, noticeClass } from './isles/places';

/** Says that the server has another version of the panel, and loads it. */
export function UpdateNotice() {
  const isOutdated = useBuild((s) => s.isOutdated);
  const hasFile = useCurrentFile() !== undefined;
  useEffect(watchBuild, []);
  if (!isOutdated) return null;
  const { outdated, reload } = fourPanelTexts().format;
  const notice = (
    <div role="status" className={noticeClass('note')}>
      <span>{outdated}</span>
      <Button className="rounded-full" onClick={() => void reloadPage()}>
        {reload}
      </Button>
    </div>
  );
  return hasFile ? <InNotices>{notice}</InNotices> : <div className="pointer-events-none fixed inset-x-3 bottom-3 z-40 flex justify-center">{notice}</div>;
}
