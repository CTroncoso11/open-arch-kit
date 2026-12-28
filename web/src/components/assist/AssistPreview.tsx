import { useMemo, useState } from 'react';
import type { AssistEntry } from '../../store/assist';
import { proposalOf, removesMost, type PageItem, type Proposal, type Replaced } from '../../store/assist-proposal';
import { useDoc } from '../../store/doc';
import type { AssistResult } from '../../../../src/assist/ask.ts';
import { animationNames, animationWords, type AnimationDiff } from '../../../../src/model/animation-diff.ts';
import { aspectName, isChanged, type DiffStatus } from '../../../../src/model/diff.ts';
import { assistApplyTexts } from '../../../../src/i18n/assist-apply.ts';
import { collabTexts } from '../../../../src/i18n/collab.ts';
import { KIND_LABEL } from '../shell/kinds';
import { Button } from '../ui/Button';
import { applyEntry, closeView, discardEntry, seeEntry, undoEntry, useProposalView } from './proposal-view';
import { PROSE } from './prose';

const SHOWN = 6;
const ERRORS_SHOWN = 5;
const SMALL = 'text-[11px] leading-normal pointer-coarse:text-[13px]';
const ALARM = `rounded-lg bg-risk-soft px-2.5 py-2 break-words text-risk ${SMALL}`;
const MORE = `cursor-pointer self-start rounded font-bold text-blue hover:underline focus-visible:outline-2 focus-visible:outline-brand pointer-coarse:min-h-11 ${SMALL}`;

const MARK: Record<DiffStatus, { sign: string; tone: string }> = {
  added: { sign: '+', tone: 'text-ok-ink' },
  removed: { sign: '−', tone: 'text-risk' },
  changed: { sign: '~', tone: 'text-prop' },
};
const ORDER: readonly DiffStatus[] = ['added', 'removed', 'changed'];

const countOf = (items: readonly PageItem[], status: DiffStatus): number => items.filter((i) => i.status === status).length;

function labelOf({ label, aspects, lost, isReplaced }: PageItem): string {
  const t = collabTexts().preview;
  const notes = [...aspects.map(aspectName), ...(isReplaced ? [t.replacedPage] : []), ...(lost === undefined ? [] : [t.lost(lost)])];
  return notes.length > 0 ? `${label} (${notes.join(', ')})` : label;
}

interface Row {
  status: DiffStatus;
  text: string;
}

/** The first rows, and the others when the person asks for them. */
function Rows({ rows, all = false }: { rows: readonly Row[]; all?: boolean }) {
  const t = collabTexts();
  const [isWhole, setWhole] = useState(all);
  return (
    <>
      <ul className={`flex flex-col gap-px ${SMALL}`}>
        {(isWhole ? rows : rows.slice(0, SHOWN)).map(({ status, text }, i) => (
          <li key={`${i}:${text}`} className="truncate" title={text}>
            <span aria-hidden className={`inline-block w-3 font-mono font-bold ${MARK[status].tone}`}>
              {MARK[status].sign}
            </span>
            <span className="sr-only">{t.proposal[status]} </span>
            {text}
          </li>
        ))}
      </ul>
      {!all && rows.length > SHOWN && (
        <button type="button" aria-expanded={isWhole} className={MORE} onClick={() => setWhole(!isWhole)}>
          {isWhole ? t.preview.showLess : t.preview.showMore(rows.length - SHOWN)}
        </button>
      )}
    </>
  );
}

function GroupLine({ title, items }: { title: string; items: readonly PageItem[] }) {
  const rows = ORDER.flatMap((status) => items.filter((i) => i.status === status)).map((item) => ({ status: item.status, text: labelOf(item) }));
  if (rows.length === 0) return null;
  return (
    <div className="flex flex-col gap-0.5">
      <div className={`flex items-center gap-2 font-bold text-ink ${SMALL}`}>
        <span className="flex-1">{title}</span>
        <span className="sr-only">{collabTexts().proposal.summary(countOf(items, 'added'), countOf(items, 'removed'), countOf(items, 'changed'))}</span>
        {ORDER.map((status) => (
          <span key={status} aria-hidden className={`tabular-nums ${countOf(items, status) > 0 ? MARK[status].tone : 'font-normal text-muted'}`}>
            {MARK[status].sign}
            {countOf(items, status)}
          </span>
        ))}
      </div>
      <Rows rows={rows} />
    </div>
  );
}

const rowsOf = (status: DiffStatus, names: readonly string[]): Row[] => names.map((text) => ({ status, text }));

/** The drawing is another one: comparing it piece by piece would say nothing. */
function ReplacedBy({ replaced: { from, to, names, gone, isEmpty } }: { replaced: Replaced }) {
  const t = collabTexts().preview;
  const count = names.length;
  const title = from === undefined ? t.firstOne(KIND_LABEL[to]) : from === to ? t.sameType : t.replaced(KIND_LABEL[from], KIND_LABEL[to]);
  const whole = isEmpty ? t.newEmpty : count > 0 ? t.newDrawing(count) : t.newOne;
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs leading-normal font-bold text-ink pointer-coarse:text-[13px]">{title}</p>
      {(from !== undefined || count > 0) && <p className={`text-ink ${SMALL}`}>{from === undefined ? t.withPieces(count) : whole}</p>}
      {count > 0 && <Rows rows={rowsOf('added', names)} />}
      {gone.length > 0 && (
        <>
          <p className={`mt-1 text-ink ${SMALL}`}>{t.gone}</p>
          <Rows rows={rowsOf('removed', gone)} />
        </>
      )}
    </div>
  );
}

function Movement({ animation }: { animation: AnimationDiff }) {
  const t = collabTexts().preview;
  const [isNamed, setNamed] = useState(false);
  const names = animationNames(animation);
  return (
    <div className="flex flex-col gap-0.5">
      <p className={`font-bold text-ink ${SMALL}`}>{t.movement}</p>
      <Rows rows={animationWords(animation)} all />
      {names.length > 0 && (
        <button type="button" aria-expanded={isNamed} className={MORE} onClick={() => setNamed(!isNamed)}>
          {isNamed ? t.hideNames : t.names}
        </button>
      )}
      {isNamed && <p className={`break-words text-muted ${SMALL}`}>{names.join(' · ')}</p>}
    </div>
  );
}

function Changes({ proposal: { diff, replaced, pieces, pages } }: { proposal: Proposal }) {
  const t = collabTexts().preview;
  const items = diff?.items ?? [];
  if (!replaced && !(diff && isChanged(diff)) && pages.length + pieces.length === 0) return <p className={`text-muted ${SMALL}`}>{t.unlisted}</p>;
  return (
    <div role="group" aria-label={t.summary} className="flex flex-col gap-2">
      {replaced && <ReplacedBy replaced={replaced} />}
      <GroupLine title={t.nodes} items={[...items.filter((i) => i.target === 'node' || i.target === 'shape'), ...pieces]} />
      <GroupLine title={t.zones} items={items.filter((i) => i.target === 'zone')} />
      <GroupLine title={t.edges} items={items.filter((i) => i.target === 'edge')} />
      <GroupLine title={t.pages} items={pages} />
      {diff?.animation && <Movement animation={diff.animation} />}
      {diff?.definitions?.map((change) => (
        <p key={change} className={`text-ink ${SMALL}`}>
          {change}
        </p>
      ))}
    </div>
  );
}

function Problems({ errors }: Pick<AssistResult, 'errors'>) {
  const t = collabTexts().preview;
  return (
    <div role="alert" className={ALARM}>
      <b>{t.invalid}</b>
      <ul className="mt-1 list-disc pl-4">
        {errors.slice(0, ERRORS_SHOWN).map((d, i) => (
          <li key={`${i}:${d.message}`}>
            {t.line(d.line)}
            {d.message}
          </li>
        ))}
        {errors.length > ERRORS_SHOWN && <li>{t.more(errors.length - ERRORS_SHOWN)}</li>}
      </ul>
    </div>
  );
}

/** The answer did not come to its end: by the person, by the service, or by the most of one request. */
function Unfinished({ end, canApply }: { end: AssistResult['end']; canApply: boolean }) {
  const t = collabTexts().assist;
  if (end === 'done') return null;
  const why = { stopped: t.stopped, failed: t.failed, limit: canApply ? t.limit : t.limitEmpty };
  return <p className={`text-prop ${SMALL}`}>{why[end]}</p>;
}

interface ProposalCardProps {
  entry: AssistEntry;
  proposal: Proposal;
  errors: AssistResult['errors'];
}

/** What a ready answer would change, with Aplicar / Descartar; asks again before most of the drawing goes away. */
function ProposalCard({ entry, proposal, errors }: ProposalCardProps) {
  const current = useDoc((s) => s.text);
  const isSeen = useProposalView((s) => s.view?.id === entry.id);
  const fits = useProposalView((s) => s.view?.id !== entry.id || s.view.fits);
  const [isSure, setSure] = useState(false);
  const t = collabTexts().preview;
  const common = collabTexts().common;
  const invalid = errors.length > 0;
  const isWaiting = entry.status === 'ready';
  const canApply = isWaiting && !invalid;
  const replaces = canApply && proposal.replaced?.from !== undefined;
  const wipes = canApply && !replaces && (proposal.losesWhole || removesMost(proposal));
  const isBig = replaces || wipes;

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-line px-3 py-2.5">
      <Changes proposal={proposal} />
      {invalid && <Problems errors={errors} />}
      {wipes && (
        <p role="alert" className={ALARM}>
          {proposal.losesWhole ? t.wipesWhole : t.wipes(proposal.nodesRemoved, proposal.nodesBefore)}
        </p>
      )}
      {canApply && !fits && (
        <p role="alert" className={ALARM}>
          {assistApplyTexts().doesNotFit}
        </p>
      )}
      {canApply && fits && current !== entry.before && <p className={`text-prop ${SMALL}`}>{t.stale}</p>}
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        {isWaiting && (
          <>
            {canApply && (
              <Button className="mr-auto" data-see={entry.id} aria-pressed={isSeen} active={isSeen} onClick={() => (isSeen ? closeView() : void seeEntry(entry.id))}>
                {t.see}
              </Button>
            )}
            <Button variant="ghost" onClick={() => discardEntry(entry.id)}>
              {common.discard}
            </Button>
            {isBig && !isSure ? (
              <Button variant="danger" disabled={!fits} onClick={() => setSure(true)}>
                {t.confirmApply}
              </Button>
            ) : (
              <Button variant={isBig ? 'danger' : 'primary'} disabled={invalid || !fits} onClick={() => void applyEntry(entry.id)}>
                {replaces ? t.replaceAndApply : wipes ? t.wipeAndApply : common.apply}
              </Button>
            )}
          </>
        )}
        {entry.status === 'applied' && (
          <>
            <span className={`mr-auto text-ok-ink ${SMALL}`}>{t.applied}</span>
            {current === entry.appliedText && (
              <Button title="Ctrl+Z" onClick={() => undoEntry(entry.id)}>
                {t.undo}
              </Button>
            )}
          </>
        )}
        {entry.status === 'discarded' && <span className={`mr-auto text-muted ${SMALL}`}>{t.discarded}</span>}
      </div>
    </div>
  );
}

/** What the model says, and the change it proposes when there is one. */
export function AssistPreview({ entry }: { entry: AssistEntry }) {
  const page = useDoc((s) => s.page);
  const { result } = entry;
  const at = entry.page ?? page;
  const proposal = useMemo(() => (result?.changed ? proposalOf(entry.file, entry.before, result, at) : undefined), [entry.before, entry.file, result, at]);
  if (!result) return null;
  return (
    <>
      {result.summary !== '' && <p className={`text-ink ${PROSE}`}>{result.summary}</p>}
      <Unfinished end={result.end} canApply={result.changed && result.errors.length === 0} />
      {proposal && <ProposalCard entry={entry} proposal={proposal} errors={result.errors} />}
    </>
  );
}
