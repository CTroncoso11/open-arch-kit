import { useEffect, useId, useState } from 'react';
import type * as Y from 'yjs';
import { animationSummary } from '../../../../src/model/animation-diff.ts';
import { aspectName, type DiffStatus, type DocDiff } from '../../../../src/model/diff.ts';
import { useUi } from '../../store/ui';
import { applyProposal, discardProposal, proposalDiff, watchProposal, type ConnectorProposal } from '../../sync/proposal';
import { useSync } from '../../sync/status';
import { InNotices, noticeClass } from '../shell/isles/places';
import { Button } from '../ui/Button';
import { collabTexts } from '../../../../src/i18n/collab.ts';

const t = collabTexts().proposal;
const STATUS_TEXT: Record<DiffStatus, string> = { added: t.added, removed: t.removed, changed: t.changed };
const SHORT_COMMIT = 7;


interface Pending {
  proposal: ConnectorProposal;
  ydoc: Y.Doc;
}

function usePendingProposal(): Pending | undefined {
  const [pending, setPending] = useState<Pending>();
  useEffect(() => watchProposal((proposal, ydoc) => setPending(proposal && ydoc ? { proposal, ydoc } : undefined)), []);
  return pending;
}

function ProposalList({ proposal, diff, id }: { proposal: ConnectorProposal; diff: DocDiff | undefined; id: string }) {
  const { added, removed, changed } = proposal.summary;
  return (
    <ul id={id} aria-label={t.list} className="mt-1.5 max-h-56 overflow-auto border-t border-[#e6d694] pt-1.5">
      {diff?.animation && <li className="py-0.5">{animationSummary(diff.animation)}</li>}
      {diff?.definitions?.map((change) => (
        <li key={change} className="py-0.5">
          {change}
        </li>
      ))}
      {diff ? (
        diff.items.map((item) => (
          <li key={item.key} className="flex gap-2 py-0.5">
            <b className="w-14 flex-none">{STATUS_TEXT[item.status]}</b>
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {item.aspects.length > 0 && <span className="flex-none text-muted">{item.aspects.map(aspectName).join(', ')}</span>}
          </li>
        ))
      ) : (
        <li>
          {t.summary(added, removed, changed)}
        </li>
      )}
    </ul>
  );
}

/**
 * The connector's pending proposal for the open document: how many changes and from which commit, the list, and (for
 * editors) apply it as one undoable edit or discard it.
 */
export function ProposalBanner() {
  const pending = usePendingProposal();
  const canEdit = useSync((s) => s.access === 'edit' && !s.lost);
  const [open, setOpen] = useState(false);
  const listId = useId();
  if (!pending) return null;
  const { proposal, ydoc } = pending;
  const diff = proposalDiff(proposal);
  const count = diff ? diff.items.length + (diff.animation ? 1 : 0) + (diff.definitions?.length ?? 0) : proposal.summary.added + proposal.summary.removed + proposal.summary.changed;
  const commit = proposal.source.commit?.slice(0, SHORT_COMMIT);
  const applicable = proposal.base !== undefined && proposal.content !== undefined;
  const apply = (): void => {
    const notify = useUi.getState().notify;
    if (applyProposal(ydoc)) notify(t.applied);
    else notify(t.applyFailed, 'bad');
  };
  return (
    <InNotices>
      <div role="region" aria-label={t.region} className={noticeClass('warn', 'order-5 !block w-[min(560px,100%)] !text-left')}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 flex-1">
            <b>{t.proposes(count)}</b>
            {commit && (
              <>
                {' '}
                {t.fromCommit} <code>{commit}</code>
              </>
            )}
          </span>
          <Button className="rounded-full" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)}>
            {open ? t.hide : t.show}
          </Button>
          {canEdit && applicable && (
            <Button className="rounded-full" variant="primary" onClick={apply}>
              {collabTexts().common.apply}
            </Button>
          )}
          {canEdit && <Button className="rounded-full" onClick={() => discardProposal(ydoc)}>{collabTexts().common.discard}</Button>}
        </div>
        {canEdit && !applicable && <p className="mt-1">{t.tooBig}</p>}
        {open && <ProposalList proposal={proposal} diff={diff} id={listId} />}
      </div>
    </InNotices>
  );
}
