import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { CHART_KINDS, type ChartKind } from 'oak-format/engine/model/parts/chart.js';
import { inspectorTexts } from '../../../../../src/i18n/inspector.ts';
import { shellTexts } from '../../../../../src/i18n/shell.ts';

const SOFT = { opacity: 0.45 };

const DRAWINGS: Readonly<Record<ChartKind, ReactNode>> = {
  bar: <path d="M5 26V14h6v12zM15 26V6h6v20zM25 26V11h6v15z" />,
  hbar: <path d="M5 4h20v6H5zM5 12h28v6H5zM5 20h13v6H5z" />,
  stacked: (
    <>
      <path d="M8 26v-9h8v9zM22 26V15h8v11z" />
      <path d="M8 17V9h8v8zM22 15V4h8v11z" style={SOFT} />
    </>
  ),
  line: <path d="M4 23l9-10 8 6 13-14" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />,
  area: (
    <>
      <path d="M4 27V19l9-8 8 5 13-11v22z" style={SOFT} />
      <path d="M4 19l9-8 8 5 13-11" fill="none" stroke="currentColor" strokeWidth="2" />
    </>
  ),
  pie: (
    <>
      <path d="M20 15V3a12 12 0 0 1 10 18z" />
      <path d="M20 15l10 6A12 12 0 1 1 20 3z" style={SOFT} />
    </>
  ),
  donut: (
    <g fill="none" stroke="currentColor" strokeWidth="6">
      <circle cx="20" cy="15" r="9" style={SOFT} />
      <path d="M20 6a9 9 0 0 1 8 13" />
    </g>
  ),
  combo: (
    <>
      <path d="M6 27v-7h6v7zM17 27V17h6v10zM28 27v-5h6v5z" style={SOFT} />
      <path d="M9 14l11-6 11-5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </>
  ),
  scatter: (
    <>
      <circle cx="8" cy="22" r="2.5" />
      <circle cx="14" cy="15" r="2.5" />
      <circle cx="22" cy="19" r="2.5" />
      <circle cx="25" cy="8" r="2.5" />
      <circle cx="33" cy="12" r="2.5" />
    </>
  ),
  radar: (
    <>
      <path d="M20 2l13 9-5 16H12L7 11z" fill="none" stroke="currentColor" strokeWidth="1" style={SOFT} />
      <path d="M20 7l8 6-5 10-9-1-1-9z" />
    </>
  ),
  funnel: <path d="M4 4h32l-4 6H8zM10 12h20l-3 6H13zM14 20h12v7H14z" />,
  heatmap: (
    <>
      <path d="M6 4h9v7H6zM25 12h9v7h-9zM16 20h8v7h-8z" />
      <path d="M16 4h8v7h-8zM6 12h9v7H6zM25 20h9v7h-9z" style={{ opacity: 0.55 }} />
      <path d="M25 4h9v7h-9zM16 12h8v7h-8zM6 20h9v7H6z" style={{ opacity: 0.25 }} />
    </>
  ),
};

const STEPS: Readonly<Record<string, number>> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };

/** The kinds of chart as small drawings; arrows move the pick. */
export function ChartKindGrid({ value, onPick }: { value: ChartKind; onPick: (kind: ChartKind) => void }) {
  const texts = shellTexts().chartPanel;
  const tiles = useRef<(HTMLButtonElement | null)[]>([]);
  const onKeyDown = (e: KeyboardEvent, index: number): void => {
    const step = STEPS[e.key];
    if (step === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    const next = (index + step + CHART_KINDS.length) % CHART_KINDS.length;
    tiles.current[next]?.focus();
    onPick(CHART_KINDS[next] ?? value);
  };
  return (
    <div role="radiogroup" aria-label={inspectorTexts().chart.kind} className="grid grid-cols-[repeat(auto-fill,minmax(58px,1fr))] gap-1">
      {CHART_KINDS.map((kind, i) => (
        <button
          key={kind}
          ref={(el) => {
            tiles.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={kind === value}
          tabIndex={kind === value ? 0 : -1}
          onClick={() => onPick(kind)}
          onKeyDown={(e) => onKeyDown(e, i)}
          className={`flex min-w-0 cursor-pointer flex-col items-center gap-0.5 rounded border px-0.5 pt-1.5 pb-1 text-[9px] leading-[1.15] font-semibold text-navy focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-default ${kind === value ? 'border-brand bg-brand/10' : 'border-line bg-white hover:enabled:bg-soft'}`}
        >
          <svg aria-hidden viewBox="0 0 40 30" className="h-6 w-8 fill-current">
            {DRAWINGS[kind]}
          </svg>
          <span className="line-clamp-2 break-words">{texts.kinds[kind]}</span>
        </button>
      ))}
    </div>
  );
}
