import { useEffect, useRef, useState, type ReactNode } from 'react';
import { animationSummary } from '../../../../src/model/animation-diff.ts';
import { aspectName, diffSummary, type DiffItem, type DiffStatus, type DiffTarget, type DocDiff } from '../../../../src/model/diff.ts';
import { modelTexts } from 'oak-format/engine/i18n/model.js';
import { useCovered } from '../assist/place';
import { InNotices } from '../shell/isles/places';
import { Button } from '../ui/Button';
import { Glyph } from '../ui/Glyph';
import { focusDifference, stopComparison, useVersionDiff } from './version-diff';
import { canvasTexts } from '../../../../src/i18n/canvas.ts';
import { collabTexts } from '../../../../src/i18n/collab.ts';
import { sceneDiffTexts } from '../../../../src/i18n/scene-diff.ts';

const STATUS: Record<DiffStatus, { word: string; dot: string }> = {
  added: { word: canvasTexts().versionDiff.status.added, dot: 'bg-ok' },
  removed: { word: canvasTexts().versionDiff.status.removed, dot: 'border-2 border-dashed border-risk' },
  changed: { word: canvasTexts().versionDiff.status.changed, dot: 'bg-[#1f6fc4] dark:bg-[#5aa3ea]' },
};
const TARGET: Record<DiffTarget, string> = { ...canvasTexts().versionDiff.target, shape: sceneDiffTexts().shape };
const LEGEND: readonly DiffStatus[] = ['added', 'changed', 'removed'];

export const Dot = ({ status }: { status: DiffStatus }) => <span aria-hidden="true" className={`inline-block size-2.5 shrink-0 rounded-full ${STATUS[status].dot}`} />;

function ItemButton({ item, focused, onPick }: { item: DiffItem; focused: boolean; onPick: (key: string) => void }) {
  const detail = [TARGET[item.target], ...item.aspects.map(aspectName)].join(' · ');
  return (
    <button
      type="button"
      aria-pressed={focused}
      onClick={() => onPick(item.key)}
      className={`flex w-full cursor-pointer items-center gap-2 px-2.5 py-1 text-left text-xs focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand ${focused ? 'bg-ember/15' : 'hover:bg-soft'}`}
    >
      <Dot status={item.status} />
      <span className="sr-only">{STATUS[item.status].word}:</span>
      <span className="min-w-0 truncate text-ink">{item.label}</span>
      <span className="ml-auto shrink-0 text-[11px] text-muted">{detail}</span>
    </button>
  );
}

/** The differences on the canvas: each one goes to its place and stands out. */
export function DifferenceList({ items, className = '', onPick = focusDifference }: { items: readonly DiffItem[]; className?: string; onPick?: (key: string) => void }) {
  const focus = useVersionDiff((s) => s.focus);
  return (
    <ul aria-label={canvasTexts().versionDiff.differences} className={`min-h-0 overflow-auto rounded-md border border-line ${className}`}>
      {items.map((item) => (
        <li key={item.key} className="border-b border-line last:border-b-0">
          <ItemButton item={item} focused={item.key === focus} onPick={onPick} />
        </li>
      ))}
    </ul>
  );
}

const SMALL = 'text-[11px] leading-4 pointer-coarse:text-[13px]';

/** How many elements of each kind of change the canvas marks, with their colors. */
export function DiffCounts({ diff, words }: { diff: DocDiff; words: Record<DiffStatus, (n: number) => string> }) {
  return (
    <ul aria-label={collabTexts().proposalView.legend} className={`flex flex-wrap gap-x-3 gap-y-1 text-ink ${SMALL}`}>
      {LEGEND.filter((status) => diff[status] > 0).map((status) => (
        <li key={status} className="flex items-center gap-1.5">
          <Dot status={status} />
          {words[status](diff[status])}
        </li>
      ))}
    </ul>
  );
}

interface DiffFrameProps {
  label: string;
  title: string;
  /** What the person must know about the diagram meanwhile. */
  hint: string;
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
}

/** The isle over the canvas while it shows differences, clear of the assistant. It takes the focus when it comes. */
export function DiffFrame({ label, title, hint, closeLabel, onClose, children }: DiffFrameProps) {
  const bar = useRef<HTMLElement>(null);
  const [row, setRow] = useState<HTMLElement | null>(null);
  const covered = useCovered(row);
  useEffect(() => bar.current?.focus({ preventScroll: true }), [row]);
  return (
    <InNotices>
      <div ref={setRow} style={{ paddingRight: covered }} className="order-1 flex w-full flex-none justify-center">
        <section
          ref={bar}
          tabIndex={-1}
          aria-label={label}
          className="pointer-events-auto flex w-[min(520px,100%)] animate-grow flex-col gap-2 rounded-[18px] bg-white px-3 py-2.5 shadow-isle outline-none"
        >
          <div className="flex items-start gap-2">
            <p className="min-w-0 flex-1 text-xs leading-4 text-ink pointer-coarse:text-[13px]">
              <b className="block truncate" title={title}>
                {title}
              </b>
              <span className="text-muted">{hint}</span>
            </p>
            <Button variant="ghost" aria-label={closeLabel} title={`${closeLabel} (Esc)`} className="-mt-1 -mr-1.5 w-7 px-0" onClick={onClose}>
              <Glyph name="close" className="size-3.5" />
            </Button>
          </div>
          {children}
        </section>
      </div>
    </InNotices>
  );
}

/** Counts and list of the differences with a saved version, while the canvas shows them. Escape ends the comparison. */
export function VersionDiffBar({ onBack }: { onBack?: () => void }) {
  // One with another side has a bar of its own.
  const comparison = useVersionDiff((s) => (s.comparison?.after ? undefined : s.comparison));
  const comparing = comparison !== undefined;
  const [isListed, setListed] = useState(false);

  useEffect(() => {
    if (!comparing) return;
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') stopComparison();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [comparing]);

  useEffect(
    () => () => {
      if (!useVersionDiff.getState().comparison?.after) stopComparison();
    },
    [],
  );

  if (!comparison) return null;
  const { name, drawn, diff, fallback } = comparison;
  const t = canvasTexts().versionDiff;
  const movement = diff.animation && animationSummary(diff.animation);
  const hasItems = drawn && diff.items.length > 0;
  // The counts already say it in color; the rest of the line is what the canvas cannot mark.
  const summary = drawn ? diffSummary(diff) : fallback;
  const isCounted = hasItems && !diff.animation && !diff.definitions;
  return (
    <DiffFrame label={t.label} title={t.comparingWith(name)} hint={t.readOnly} closeLabel={t.exit} onClose={stopComparison}>
      <p aria-live="polite" className={isCounted ? 'sr-only' : `text-ink ${SMALL}`}>
        {summary}
      </p>
      {!drawn && movement && !fallback.includes(movement) && <p className={`text-ink ${SMALL}`}>{movement}</p>}
      {hasItems && isListed && <DifferenceList items={diff.items} className="max-h-[22dvh]" />}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        {hasItems && <DiffCounts diff={diff} words={modelTexts().diff} />}
        <div className="ml-auto flex gap-1.5">
          {hasItems && (
            <Button variant="ghost" aria-expanded={isListed} onClick={() => setListed(!isListed)}>
              {t.list}
            </Button>
          )}
          {onBack && <Button onClick={onBack}>{t.back}</Button>}
        </div>
      </div>
    </DiffFrame>
  );
}
