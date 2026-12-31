import { useDoc } from '../../store/doc';
import { isReadOnlyRole, useSync, type AccessLoss, type ReadOnlyRole } from '../../sync/status';
import { noticeClass } from '../shell/isles/places';
import { Button } from '../ui/Button';
import { downloadText } from './download-text';
import { HOME_HASH } from './route';
import { endSession, useCloud } from './state';
import { collabTexts } from '../../../../src/i18n/collab.ts';

const t = collabTexts().access;
const common = collabTexts().common;

const LOSS_TEXT: Record<AccessLoss, string> = {
  deleted: t.deleted,
  revoked: t.revoked,
  session: t.session,
  refused: t.refused,
};

const NOW_ONLY: Record<ReadOnlyRole, string> = {
  view: t.nowView,
  comment: t.nowComment,
};

/** The open document's file name, for a downloaded copy. */
const useCopyName = (): string => {
  const doc = useCloud((s) => s.current);
  return `${doc?.title ?? t.fallbackName}.${doc?.format ?? 'json'}`;
};

/** The server refused the open document: nothing is saved from now on, so offer the text on screen as a file. */
export function AccessLostBanner() {
  const lost = useSync((s) => s.lost);
  const name = useCopyName();
  if (!lost) return null;
  return (
    <div role="alert" className={noticeClass('bad', 'order-1')}>
      <span>
        <b>{LOSS_TEXT[lost]}</b> · {t.notSaving}
      </span>
      <Button variant="primary" className="rounded-full" onClick={() => downloadText(useDoc.getState().text, name)}>
        {common.downloadCopy}
      </Button>
      {lost === 'session' ? (
        <Button className="rounded-full" onClick={endSession}>{t.signInAgain}</Button>
      ) : (
        <a href={HOME_HASH} className="font-bold text-risk underline">
          {common.backToDiagrams}
        </a>
      )}
    </div>
  );
}

/** The document has no place left; the socket gets in by itself when someone leaves. */
export function FullBanner() {
  const full = useSync((s) => s.full && !s.lost);
  if (!full) return null;
  return (
    <div role="alert" className={noticeClass('bad', 'order-1')}>
      <span>
        <b>{t.full}</b> · {t.fullHint}
      </span>
    </div>
  );
}

/** The server does not take the last changes for their size: they stay here until the document is smaller. */
export function TooBigBanner() {
  const tooBig = useSync((s) => s.tooBig && !s.lost);
  const name = useCopyName();
  if (!tooBig) return null;
  return (
    <div role="alert" className={noticeClass('bad', 'order-1')}>
      <span>{t.tooBig}</span>
      <Button variant="primary" className="rounded-full" onClick={() => downloadText(useDoc.getState().text, name)}>
        {common.downloadCopy}
      </Button>
    </div>
  );
}

/** The document reopened with less access, or after the server refused a change: what was on screen did not reach it. */
export function RefusedBanner() {
  const refused = useSync((s) => s.refused);
  const name = useCopyName();
  if (!refused) return null;
  return (
    <div role="alert" className={noticeClass('bad', 'order-1')}>
      <span>
        {isReadOnlyRole(refused.role) && <b>{NOW_ONLY[refused.role]} · </b>}
        {t.notSaved}
      </span>
      <Button variant="primary" className="rounded-full" onClick={() => downloadText(refused.text, name)}>
        {common.downloadCopy}
      </Button>
      <Button className="rounded-full" onClick={() => useSync.setState({ refused: undefined })}>{t.understood}</Button>
    </div>
  );
}
