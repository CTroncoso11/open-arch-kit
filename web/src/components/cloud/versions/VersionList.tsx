import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { Version } from '../../../api/cloud';
import { collabTexts } from '../../../../../src/i18n/collab.ts';
import { Button, TOUCH_TARGET } from '../../ui/Button';
import { Glyph } from '../../ui/Glyph';
import { byDay, timeLabel, versionName } from './content';

const t = collabTexts().versions;

interface VersionListProps {
  versions: readonly Version[];
  /** The version shown beside the list; on a phone nothing is beside it. */
  shown: string | undefined;
  compact: boolean;
  /** The version the person comes back from: its row takes the focus. */
  comingFrom?: string;
  onPick: (id: string) => void;
  /** Asks for older ones; undefined when there are none. */
  onOlder?: () => void;
  busy: boolean;
}

/** The versions by day, newest first. The arrows move between them, and Tab goes on to the rest of the panel. */
export function VersionList({ versions, shown, compact, comingFrom, onPick, onOlder, busy }: VersionListProps) {
  const box = useRef<HTMLDivElement>(null);
  const [first] = useState(comingFrom);
  useEffect(() => {
    if (first) box.current?.querySelector<HTMLElement>(`[data-version="${CSS.escape(first)}"]`)?.focus();
  }, [first]);

  const move = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-version]')];
    const at = rows.findIndex((row) => row === document.activeElement);
    if (at < 0) return;
    e.preventDefault();
    rows[at + (e.key === 'ArrowDown' ? 1 : -1)]?.focus();
  };

  const tabStop = versions.some(({ id }) => id === shown) ? shown : versions[0]?.id;
  return (
    <div ref={box} role="group" aria-label={t.list} onKeyDown={move} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3 [scrollbar-width:thin]">
      {byDay(versions).map(({ label, versions: ofDay }) => (
        <section key={label} aria-label={label}>
          <h3 className="sticky top-0 z-[1] bg-white px-2 pt-2.5 pb-1 text-xs font-normal text-muted">{label}</h3>
          <ul className="flex flex-col gap-px">
            {ofDay.map((version) => {
              const isShown = !compact && version.id === shown;
              return (
                <li key={version.id}>
                  <button
                    type="button"
                    data-version={version.id}
                    tabIndex={version.id === tabStop ? 0 : -1}
                    aria-current={isShown || undefined}
                    onClick={() => onPick(version.id)}
                    className={`flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-lg px-2 text-left text-[13px] text-ink transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand ${TOUCH_TARGET} ${isShown ? 'bg-ember/20' : 'hover:bg-ink/5'}`}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      <span className={version.auto ? '' : 'font-bold'}>{versionName(version)}</span>
                      {version.author && <span className="text-muted"> · {version.author}</span>}
                    </span>
                    <time dateTime={version.createdAt} className={`flex-none text-xs tabular-nums ${isShown ? 'text-ink' : 'text-muted'}`}>
                      {timeLabel(version.createdAt)}
                    </time>
                    {compact && <Glyph name="chevron" className="size-4 -rotate-90 text-muted" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {onOlder && (
        <Button variant="ghost" className="mt-2 w-full" disabled={busy} onClick={onOlder}>
          {t.older}
        </Button>
      )}
    </div>
  );
}

const WIDTHS = ['w-28', 'w-20', 'w-32', 'w-20', 'w-24'] as const;

/** The place of the rows while they load. */
export function VersionListLoading() {
  return (
    <div role="status" className="flex-1 px-4 pt-4">
      <span className="sr-only">{t.loadingList}</span>
      {WIDTHS.map((width, i) => (
        <span key={i} aria-hidden className="flex h-9 animate-pulse items-center justify-between motion-reduce:animate-none">
          <span className={`h-3 rounded-full bg-ink/8 ${width}`} />
          <span className="h-3 w-10 rounded-full bg-ink/8" />
        </span>
      ))}
    </div>
  );
}
