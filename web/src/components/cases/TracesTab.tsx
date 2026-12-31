import { useEffect, useMemo, useRef, type KeyboardEvent } from 'react';
import { casesPanelTexts } from '../../../../src/i18n/cases-panel.ts';
import type { Trace, TraceCall } from 'oak-format/engine/model/data/types.js';
import { useUi } from '../../store/ui';
import { useTimeline } from '../canvas/player/timeline-store';
import { usePieces } from '../canvas/player/usePieces';
import { BackButton, IconChip, NOTE, TitleField, WIDE } from '../canvas/player/panel-parts';
import { PanelActions, PanelStrip, PanelTitle } from '../shell/panels/PanelHeader';
import { Chip } from '../ui/Chip';
import { Glyph } from '../ui/Glyph';
import { CallMargin } from './CallMargin';
import { CallWaterfall, LimitField } from './CallWaterfall';
import { barsOf, inMs, marginOf, type Bars } from './trace-bars';
import { canTrace, chooseCall, deleteTrace, openTrace, setTrace, useOpenTrace } from './trace-edit';
import { useCallLabels, type CallLabel } from './trace-labels';
import { tracePlay } from './trace-play';
import { startTrace, stopTrace, useTracePlayer, useTraceRun } from './trace-play-run';
import { useTraceView } from './trace-view';
import { connectionOf, connectionsIn, latencyIn, tracesIn, type Connection } from './trace-tree';
import type { TabProps } from './CasesTab';

const touch = (): void => {
  stopTrace();
  chooseCall(useOpenTrace.getState().chosen);
  useTimeline.getState().ask({ want: 'calls' });
};

/** The total in big numbers, or the instant while it plays. It stays in sight over everything else. */
function Total({ totalMs, limitMs }: Pick<Bars, 'totalMs'> & Pick<Trace, 'limitMs'>) {
  const t = casesPanelTexts().traces;
  const atMs = useTraceRun((s) => s.atMs);
  const ms = atMs === undefined ? totalMs : Math.round(atMs);
  return (
    <p role="status" aria-live={atMs === undefined ? 'polite' : 'off'} className="m-0 flex flex-wrap items-baseline gap-x-2.5 px-4 pt-1 pb-2 text-ink">
      <b className="text-[22px] leading-7 font-black tabular-nums">{t.ms(inMs(ms))}</b>
      <CallMargin totalMs={ms} limitMs={limitMs} className="self-center text-[14px] tabular-nums" />
    </p>
  );
}

function PlayButton({ canPlay, onPlay }: { canPlay: boolean; onPlay: () => void }) {
  const t = casesPanelTexts().traces;
  const isOn = useTraceRun((s) => s.isOn);
  const name = isOn ? t.stop : t.play;
  return <IconChip tone="ember" glyph={isOn ? 'stop' : 'play'} label={name} disabled={!canPlay} onClick={isOn ? stopTrace : onPlay} />;
}

function TraceBody({ doc, at, trace, locked }: TabProps & { at: number; trace: Trace }) {
  const t = casesPanelTexts().traces;
  const { names } = usePieces();
  const pulled = useOpenTrace((s) => s.pulled);
  // A drag changes only `pulled`, many times a second: the connections are read once for each document.
  const { written, wayOf } = useMemo(() => {
    const connections = connectionsIn(doc);
    return { written: latencyIn(doc, connections), wayOf: (from: string, to: string) => connectionOf(connections, from, to) };
  }, [doc]);
  const { bars, latency } = useMemo(() => {
    const isPulled = (way: Connection | undefined): boolean => pulled !== undefined && way?.from === pulled.from && way.to === pulled.to;
    const latency = (from: string, to: string): number | undefined => (pulled && isPulled(wayOf(from, to)) ? pulled.ms : written(from, to));
    return { bars: barsOf(trace, latency), latency };
  }, [written, wayOf, trace, pulled]);
  const { rows, totalMs, missing } = bars;
  const { limitMs } = trace;

  const labels = new Map<number, CallLabel>();
  for (const { call, decides } of rows) {
    const edge = wayOf(call.from, call.to)?.index;
    const ms = latency(call.from, call.to);
    if (edge !== undefined) labels.set(edge, { edge, text: ms === undefined ? t.noTime : t.ms(inMs(ms)), decides: decides || labels.get(edge)?.decides === true });
  }
  useCallLabels([...labels.values()]);
  useTraceView([...new Set(rows.flatMap(({ call }) => [call.from, call.to]))]);

  const play = tracePlay(rows, totalMs, wayOf);
  const sayEnd = (): void => {
    const margin = marginOf(totalMs, limitMs);
    const total = inMs(totalMs);
    const isOver = margin !== undefined && margin < 0;
    useUi.getState().notify(margin === undefined ? t.ended.plain(total) : isOver ? t.ended.over(total, inMs(-margin)) : t.ended.within(total), isOver ? 'bad' : 'good');
  };
  useTracePlayer({ play, totalMs, onEnd: sayEnd });
  const say = ({ from, to }: TraceCall): string => t.link(names.piece(from), names.piece(to));
  return (
    <>
      <PanelActions>
        <PlayButton
          canPlay={play.actions.length > 0}
          onPlay={() => {
            chooseCall(undefined);
            startTrace(sayEnd);
          }}
        />
      </PanelActions>
      <PanelStrip>
        <Total totalMs={totalMs} limitMs={limitMs} />
      </PanelStrip>
      <CallWaterfall trace={trace} bars={bars} locked={locked} say={say} nameOf={(id) => names.piece(id)} wayOf={wayOf} latency={latency} />
      {missing > 0 && (
        <p className={`${NOTE} flex items-start gap-1.5`}>
          <Glyph name="clock" className="mt-px size-4 flex-none" />
          {t.missing(missing)}
        </p>
      )}
      <LimitField limitMs={limitMs} totalMs={totalMs} locked={locked} onChange={(ms, isRepeat) => setTrace(at, { limitMs: ms }, isRepeat ? 'skip' : 'push')} />
    </>
  );
}

function TraceEditor({ doc, at, trace, locked }: TabProps & { at: number; trace: Trace | undefined }) {
  const t = casesPanelTexts().traces;
  const isAsking = useTimeline((s) => s.pick !== undefined);
  return (
    <>
      <BackButton label={t.back} onClick={() => openTrace(undefined)} />
      {trace ? (
        <TitleField label={t.name} locked={locked} value={trace.title} onCommit={(text) => text.trim() !== '' && setTrace(at, { title: text.trim() })} />
      ) : (
        <PanelTitle>
          <span className="block truncate">{t.add}</span>
        </PanelTitle>
      )}
      {trace ? <TraceBody doc={doc} at={at} trace={trace} locked={locked} /> : <p className={NOTE}>{t.start}</p>}
      {!locked && !isAsking && (
        <Chip on glyph={trace ? 'add' : 'touch'} onClick={touch} className={WIDE}>
          {t.touch}
        </Chip>
      )}
    </>
  );
}

function TraceList({ doc, locked, from }: TabProps & { from: number | undefined }) {
  const t = casesPanelTexts().traces;
  const list = useRef<HTMLUListElement>(null);
  // Coming back from a trace, its row takes the keyboard.
  useEffect(() => {
    if (from !== undefined) list.current?.querySelectorAll<HTMLButtonElement>('li > button:first-child')[from]?.focus({ preventScroll: true });
  }, []);
  const traces = tracesIn(doc);
  const latency = latencyIn(doc, connectionsIn(doc));
  const isReady = canTrace(doc);
  return (
    <>
      {(!isReady || traces.length === 0) && <p className={NOTE}>{isReady ? t.hint : t.noConnections}</p>}
      {traces.length > 0 && (
        <ul ref={list} aria-label={t.list} className="m-0 flex list-none flex-col gap-[7px] p-0">
          {traces.map((trace, i) => {
            if (!trace) return null;
            const { totalMs } = barsOf(trace, latency);
            return (
              <li key={i} className="flex min-h-13 items-center rounded-[17px] bg-ink/6 pr-1">
                <button
                  type="button"
                  aria-label={t.open(trace.title)}
                  onClick={() => openTrace(i)}
                  className="min-h-13 min-w-0 flex-1 cursor-pointer rounded-[17px] px-3.5 py-1.5 text-left text-ink transition-colors duration-150 hover:bg-ink/4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
                >
                  <span className="line-clamp-2 text-[14px] leading-tight font-bold break-words">{trace.title}</span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[13px] leading-tight">
                    <span className="font-mono font-bold tabular-nums">{t.ms(inMs(totalMs))}</span>
                    <CallMargin totalMs={totalMs} limitMs={trace.limitMs} />
                  </span>
                </button>
                {!locked && <IconChip tone="quiet" glyph="remove" label={t.remove(trace.title)} onClick={() => deleteTrace(i)} />}
              </li>
            );
          })}
        </ul>
      )}
      {!locked && (
        <Chip
          on
          glyph="add"
          disabled={!isReady}
          onClick={() => {
            openTrace(traces.length);
            touch();
          }}
          className={WIDE}
        >
          {t.add}
        </Chip>
      )}
    </>
  );
}

/** Escape goes back one level: a field, the open call, the trace. From the list it is for the panel. */
function goBack(e: KeyboardEvent<HTMLDivElement>): void {
  const { at, chosen } = useOpenTrace.getState();
  if (e.key !== 'Escape' || e.nativeEvent.defaultPrevented || at === undefined) return;
  e.preventDefault();
  if (e.target instanceof HTMLInputElement) return e.currentTarget.focus({ preventScroll: true });
  if (!chosen) return openTrace(undefined);
  e.currentTarget.querySelector<HTMLElement>('[data-call][aria-expanded="true"]')?.focus({ preventScroll: true });
  chooseCall(undefined);
}

/** How long the calls take: the list of traces, or the one that is open. */
export function TracesTab({ doc, locked }: TabProps) {
  const at = useOpenTrace((s) => s.at);
  const left = useRef<number>(undefined);
  useEffect(() => {
    if (at !== undefined) left.current = at;
  }, [at]);
  return (
    <div tabIndex={-1} onKeyDown={goBack} className="flex flex-col gap-3 px-3.5 focus:outline-none">
      {at === undefined ? <TraceList doc={doc} locked={locked} from={left.current} /> : <TraceEditor doc={doc} at={at} trace={tracesIn(doc)[at]} locked={locked} />}
    </div>
  );
}
