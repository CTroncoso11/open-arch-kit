import { useEffect, useMemo, useRef, useState } from 'react';
import { ruleInfo } from 'oak-format/engine/visual-lint/policy.js';
import type { Finding, Report, Severity } from 'oak-format/engine/visual-lint/types.js';
import { reviewTexts } from '../../../../src/i18n/review-panel.ts';
import { useEditable, useView } from '../../store/doc';
import { useOverDrawing } from '../canvas/over-drawing';
import { PanelActions, PanelInfo } from '../shell/panels/PanelHeader';
import { Button } from '../ui/Button';
import { Glyph } from '../ui/Glyph';
import { IconButton } from '../ui/IconButton';
import { SEVERITIES } from './action';
import { drawFindings, showFinding } from './marks';
import { ProposalCard } from './ProposalCard';
import { activeFindings, namesOf, useReview } from './store';

const DOTS: Record<Severity, string> = { critical: 'bg-risk', high: 'bg-risk', medium: 'bg-prop', info: 'bg-steel' };

const show = (finding: Finding): void => {
  const { isStale, setFocus } = useReview.getState();
  // Its places are of a text that is gone.
  if (isStale) return;
  setFocus(finding.key);
  showFinding(finding);
};

function Row({ finding }: { finding: Finding }) {
  const { key, id, message } = finding;
  const isFocused = useReview((s) => s.focus === key);
  const isOpen = useReview((s) => s.proposal !== undefined && s.proposal.key === key);
  const isSearching = useReview((s) => s.proposal?.status === 'searching');
  const t = reviewTexts();
  return (
    <li className="border-b border-line last:border-b-0">
      <div className={`flex items-start gap-1 pr-2 ${isFocused ? 'bg-ember/15' : 'hover:bg-soft'}`}>
        <button
          type="button"
          aria-pressed={isFocused}
          onClick={() => show(finding)}
          className="min-w-0 flex-1 cursor-pointer px-3.5 py-2 text-left text-xs leading-4 text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand pointer-coarse:min-h-11 pointer-coarse:text-[13px]"
        >
          <span className="block">{message}</span>
          <span className="block truncate text-[11px] text-muted">{namesOf(finding)}</span>
        </button>
        {!ruleInfo(id).isAdvice && (
          <Button variant="ghost" className="mt-1 flex-none" aria-label={t.fixOf(message)} disabled={isSearching} onClick={() => void useReview.getState().propose(key)}>
            {t.fix}
          </Button>
        )}
      </div>
      {isOpen && <ProposalCard />}
    </li>
  );
}

/** How many findings of a kind are shown at a time: a large drawing can have thousands. */
const ROWS = 100;

function Group({ severity, findings }: { severity: Severity; findings: readonly Finding[] }) {
  const [most, setMost] = useState(ROWS);
  const list = useRef<HTMLUListElement>(null);
  const focus = useReview((s) => s.focus);
  const proposed = useReview((s) => s.proposal?.key);
  const t = reviewTexts();
  const name = t.severity[severity];
  // The one that was chosen and the one with a proposal stay in sight, wherever they are.
  const rows = findings.filter(({ key }, i) => i < most || key === focus || key === proposed);
  const next = Math.min(ROWS, findings.length - rows.length);

  // The button moves down or goes away: the keyboard goes on from the first new one.
  useEffect(() => {
    if (most > ROWS) list.current?.children[most - ROWS]?.querySelector('button')?.focus();
  }, [most]);

  return (
    <section aria-label={name}>
      <h3 className="flex items-center gap-2 px-3.5 pt-3 pb-1 text-[11px] font-bold text-muted">
        <span aria-hidden className={`size-2.5 rounded-full ${DOTS[severity]}`} />
        {name} ({findings.length})
      </h3>
      <ul ref={list}>
        {rows.map((finding) => (
          <Row key={finding.key} finding={finding} />
        ))}
      </ul>
      {next > 0 && (
        <div className="px-3.5 pt-2">
          <Button aria-label={t.moreOf(next, name)} onClick={() => setMost(most + ROWS)}>
            {t.more(next)}
          </Button>
        </div>
      )}
    </section>
  );
}

function Groups({ findings }: { findings: readonly Finding[] }) {
  return SEVERITIES.map((severity) => {
    const own = findings.filter((f) => f.severity === severity);
    return own.length > 0 && <Group key={severity} severity={severity} findings={own} />;
  });
}

/** What the rules could not measure, and why. */
function Unmeasured({ report }: { report: Report }) {
  const t = reviewTexts();
  if (report.complete) return null;
  const counts = new Map<string, number>();
  for (const { reason, count } of report.pending) counts.set(reason, (counts.get(reason) ?? 0) + count);
  return (
    <div className="mx-3.5 mt-3 rounded border border-prop bg-prop-soft px-2.5 py-2 text-xs text-[#5e4a00]">
      <b>{t.incomplete}</b>
      <ul>
        {[...counts].map(([reason, count]) => (
          <li key={reason}>{t.pending(reason, count)}</li>
        ))}
      </ul>
    </div>
  );
}

function Marks({ findings }: { findings: readonly Finding[] }) {
  const focus = useReview((s) => s.focus);
  const said = useMemo(() => JSON.stringify([focus, findings.map(({ key, severity, evidence }) => [key, severity, evidence])]), [findings, focus]);
  useOverDrawing('review', (svg) => drawFindings(svg, findings, focus), said);
  return null;
}

/** What a person would see wrong in the drawing, by how serious it is, with its place on the canvas and its fix. */
export function ReviewPanel() {
  const t = reviewTexts();
  const { status, report, isStale, error, proposal } = useReview();
  const isEditable = useEditable();
  const isHere = useView()?.kind !== 'file' && isEditable;
  const findings = useMemo(() => activeFindings(report), [report]);
  const root = useRef<HTMLElement>(null);
  const isChecking = isHere && (status === 'checking' || status === 'none' || isStale);
  const says = !isHere ? t.notHere : isChecking ? t.checking : status === 'error' ? t.failed : findings.length > 0 ? t.count(findings.length) : report?.complete ? t.fine : '';
  const hasFixes = findings.some(({ id }) => !ruleInfo(id).isAdvice);

  // The button that had the keyboard goes away with what was put right.
  useEffect(() => {
    const el = root.current;
    if (el && useReview.getState().open && document.activeElement === document.body && el.dataset.used !== undefined) el.focus({ preventScroll: true });
  }, [proposal, report]);

  return (
    <aside
      ref={root}
      aria-label={t.list}
      tabIndex={-1}
      onFocus={(e) => (e.currentTarget.dataset.used = '')}
      onBlur={(e) => {
        const to = e.relatedTarget;
        if (to instanceof Node && !e.currentTarget.contains(to)) delete e.currentTarget.dataset.used;
      }}
      className="flex min-h-0 min-w-0 flex-col bg-white outline-none"
    >
      <PanelInfo>
        <span role="status" className="truncate">
          {says}
        </span>
      </PanelInfo>
      <PanelActions>
        <IconButton label={t.again} variant="ghost" disabled={!isHere || status === 'checking'} onClick={() => void useReview.getState().run()}>
          <Glyph name="repeat" className="size-4" />
        </IconButton>
      </PanelActions>
      <div aria-busy={isChecking} className="min-h-0 flex-1 overflow-auto pb-3">
        {status === 'error' && isHere && !isStale && (
          <p role="alert" className="mx-3.5 mt-3 text-xs text-risk">
            {error}
          </p>
        )}
        {isHere && report && (
          <div className={isStale ? 'opacity-50' : ''}>
            <Unmeasured report={report} />
            {hasFixes && (
              <div className="px-3.5 pt-3">
                <Button disabled={proposal?.status === 'searching'} onClick={() => void useReview.getState().propose()}>
                  {t.fixAll}
                </Button>
              </div>
            )}
            {proposal && !findings.some(({ key }) => key === proposal.key) && <ProposalCard />}
            <Groups findings={findings} />
            {findings.length === 0 && report.complete && !isStale && <p className="px-3.5 py-6 text-center text-xs text-muted">{t.fine}</p>}
          </div>
        )}
      </div>
      {isHere && !isStale && report && <Marks findings={findings} />}
    </aside>
  );
}
