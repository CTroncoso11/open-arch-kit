import { lazy, Suspense, useEffect, useState } from 'react';
import { graphKind } from 'oak-format/engine/model/ops.js';
import { useAssist } from '../../store/assist';
import { assistApplyTexts } from '../../../../src/i18n/assist-apply.ts';
import { collabTexts } from '../../../../src/i18n/collab.ts';
import type { DocDiff } from '../../../../src/model/diff.ts';
import { sameJson } from '../../../../src/model/list-pairs.ts';
import type { PageChange } from '../../store/assist-proposal';
import { focusDifference, useVersionDiff } from '../canvas/version-diff';
import { DiffCounts, DiffFrame, DifferenceList, Dot } from '../canvas/version-diff-bar';
import { Button } from '../ui/Button';
import { Glyph } from '../ui/Glyph';
import { Segmented } from '../ui/Segmented';
import { applyEntry, closeView, discardEntry, isSameType, setPlaying, showPage, showSide, useProposalView, type ProposalView } from './proposal-view';

const ProposalPlay = lazy(() => import('./ProposalPlay').then((m) => ({ default: m.ProposalPlay })));

const SMALL = 'text-[11px] leading-4 pointer-coarse:text-[13px]';

function Legend({ diff, change: { before, after } }: { diff: DocDiff; change: PageChange }) {
  const t = collabTexts().proposalView;
  if (diff.added + diff.changed + diff.removed === 0) return <p className={`text-muted ${SMALL}`}>{diff.animation ? t.onlyMovement : sameJson(before, after) ? t.samePieces : t.unmarked}</p>;
  return <DiffCounts diff={diff} words={t} />;
}

/** Why the canvas has no colors. */
function noteOf({ change, page }: ProposalView): string {
  const t = collabTexts().proposalView;
  if (!change.after) return t.gonePage;
  if (!change.before) return page === undefined ? t.firstOne : t.newPage;
  return isSameType(change) ? t.notMarked : t.otherType;
}

function Pages({ view: { change, page } }: { view: ProposalView }) {
  const t = collabTexts();
  if (change.pages.length < 2 && change.pages.every(({ id }) => id === page)) return null;
  return (
    <div role="group" aria-label={t.proposalView.pages} className="flex max-w-full gap-1 overflow-x-auto">
      {change.pages.map(({ id, label, status }) => (
        <Button key={id} aria-pressed={id === page} active={id === page} className="flex-none" onClick={() => showPage(id)}>
          <Dot status={status} />
          <span className="sr-only">{t.proposal[status]} </span>
          <span className="max-w-40 truncate">{label}</span>
        </Button>
      ))}
    </div>
  );
}

/** What the canvas shows of a proposal that nobody applied yet, and what to do with it. Escape ends it. */
export function ProposalBar() {
  const view = useProposalView((s) => s.view);
  return view && <Bar key={view.id} view={view} />;
}

function Bar({ view }: { view: ProposalView }) {
  const comparison = useVersionDiff((s) => s.comparison);
  const prompt = useAssist((s) => s.history.find((e) => e.id === view.id)?.prompt);
  const [isListed, setListed] = useState(false);
  const { id, side, change, fits, isPlaying } = view;
  const t = collabTexts().proposalView;
  const common = collabTexts().common;
  const diff = comparison?.drawn && graphKind(comparison.before) !== undefined ? comparison.diff : undefined;
  const hasBoth = change.before !== undefined && change.after !== undefined;
  const moves = change.after?.animate !== undefined;

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (isPlaying) setPlaying(false);
      else closeView();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isPlaying]);

  const goTo = (key: string): void => {
    setPlaying(false);
    showSide('after');
    focusDifference(key);
  };

  return (
    <>
      <DiffFrame label={t.label} title={prompt ?? ''} hint={t.notYet} closeLabel={t.close} onClose={closeView}>
        <Pages view={view} />
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {diff ? <Legend diff={diff} change={change} /> : <p className={`text-ink ${SMALL}`}>{noteOf(view)}</p>}
          {diff && diff.items.length > 0 && (
            <Button variant="ghost" aria-expanded={isListed} className="ml-auto" onClick={() => setListed(!isListed)}>
              {t.list}
            </Button>
          )}
        </div>
        {diff && isListed && diff.items.length > 0 && <DifferenceList items={diff.items} className="max-h-[22dvh]" onPick={goTo} />}
        {!fits && (
          <p role="alert" className={`rounded-lg bg-risk-soft px-2.5 py-1.5 text-risk ${SMALL}`}>
            {assistApplyTexts().doesNotFit}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          {hasBoth && (
            <div className="w-40 max-sm:w-34">
              <Segmented
                label={t.sides}
                options={[
                  { value: 'before', label: t.before },
                  { value: 'after', label: t.after },
                ]}
                value={side}
                onChange={(value) => showSide(value === 'before' ? 'before' : 'after')}
              />
            </div>
          )}
          {moves && (
            <Button
              aria-pressed={isPlaying}
              title={isPlaying ? t.stop : t.play}
              onClick={() => {
                showSide('after');
                setPlaying(!isPlaying);
              }}
            >
              <Glyph name={isPlaying ? 'stop' : 'play'} className="size-3.5" />
              <span className="max-sm:sr-only">{isPlaying ? t.stop : t.play}</span>
            </Button>
          )}
          <div className="ml-auto flex gap-1.5 max-sm:gap-0.5">
            <Button variant="ghost" onClick={() => discardEntry(id)}>
              {common.discard}
            </Button>
            <Button variant="primary" disabled={!fits} onClick={() => void applyEntry(id)}>
              {common.apply}
            </Button>
          </div>
        </div>
      </DiffFrame>
      {isPlaying && (
        <Suspense>
          <ProposalPlay view={view} />
        </Suspense>
      )}
    </>
  );
}
