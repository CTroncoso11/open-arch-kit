import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { casesPanelTexts } from '../../../../src/i18n/cases-panel.ts';
import { LATENCY_MAX_MS } from 'oak-format/engine/model/data/trace-rules.js';
import type { Trace, TraceCall } from 'oak-format/engine/model/data/types.js';
import { QUIET, SQUARE } from '../canvas/player/panel-parts';
import { Chip } from '../ui/Chip';
import { Select } from '../ui/Select';
import { Stepper } from '../ui/Stepper';
import { useHeldPointer } from '../ui/useHeldPointer';
import { hurriedMs, inMs, keyOf, pulledMs, STEP_MS, widthMs, type Bars, type CallRow } from './trace-bars';
import { chooseCall, dropCall, dropPull, pullCall, setLatency, startAfter, useOpenTrace } from './trace-edit';
import { useTraceRun } from './trace-play-run';
import { isWithin, samePath, type Connection } from './trace-tree';

/** The column of the names and that of the times: the bars go between them. */
const NAMES = 104;
const TIMES = 68;
const SPACE: CSSProperties = { left: NAMES, right: TIMES };
const MOVES = 'transition-[left,width] duration-200 ease-grow';

const KEYS: Readonly<Record<string, number>> = { ArrowRight: STEP_MS, ArrowUp: STEP_MS, ArrowLeft: -STEP_MS, ArrowDown: -STEP_MS, PageUp: STEP_MS * 10, PageDown: STEP_MS * -10, Home: -LATENCY_MAX_MS };

interface WaterfallProps {
  trace: Trace;
  bars: Bars;
  locked: boolean;
  say: (call: TraceCall) => string;
  nameOf: (piece: string) => string;
  /** The connection of a call. */
  wayOf: (from: string, to: string) => Connection | undefined;
  /** Its time in the file, or the one that a drag would write. */
  latency: (from: string, to: string) => number | undefined;
}

interface Pull {
  key: string;
  /** The connection, by its ends: its place in the file can change meanwhile. */
  way: Connection;
  x: number;
  fromMs: number;
  msPerPx: number;
  /** The scale stays as it was until the bar is left. */
  wide: number;
}

/** Counts the repeats of a long press, to go faster. */
function useHurry(): (now: number, next: number, isRepeat: boolean) => number {
  const turn = useRef(0);
  return (now, next, isRepeat) => {
    turn.current = isRepeat ? turn.current + 1 : 0;
    return hurriedMs(now, next, turn.current);
  };
}

/** What a call takes and when it starts, under its bar. */
function CallEditor({ row, rows, edge, ownMs, locked, say }: Pick<WaterfallProps, 'locked' | 'say'> & { row: CallRow; rows: readonly CallRow[]; edge: number | undefined; ownMs: number | undefined }) {
  const t = casesPanelTexts().traces;
  const hurry = useHurry();
  const name = say(row.call);
  const before = rows.filter(({ path }) => !isWithin(path, row.path));
  const at = keyOf(row.path.slice(0, -1));
  return (
    <div className="relative z-1 mb-2 flex animate-drop flex-col gap-1.5 bg-white pb-1">
      {edge !== undefined && (
        <Stepper
          label={t.pull(name)}
          less={t.less(name)}
          more={t.more(name)}
          shown={ownMs === undefined ? t.noTime : t.ms(inMs(ownMs))}
          value={ownMs ?? 0}
          min={0}
          max={LATENCY_MAX_MS}
          step={STEP_MS}
          disabled={locked}
          onChange={(ms, isRepeat) => setLatency(edge, hurry(ownMs ?? 0, ms, isRepeat), isRepeat ? 'skip' : 'push')}
        >
          {t.takes}
        </Stepper>
      )}
      <div className="flex min-h-11 items-center gap-2 text-[13px] text-ink">
        <span className="flex-none">{t.starts}</span>
        <Select
          label={`${t.starts}: ${name}`}
          value={at}
          disabled={locked || before.length === 0}
          options={[{ value: '', label: t.atStart }, ...before.map(({ key, call }) => ({ value: key, label: t.after(say(call)) }))]}
          onChange={(key) => startAfter(row.path, before.find((other) => other.key === key)?.path)}
          className="ml-auto h-10 w-auto! max-w-[72%] min-w-[55%]! cursor-pointer rounded-[13px]! border-transparent! bg-ink/6! font-bold text-ellipsis disabled:cursor-default pointer-coarse:h-11"
        />
      </div>
      {!locked && rows.length > 1 && (
        <Chip glyph="remove" aria-label={t.removeCall(name)} onClick={() => dropCall(row.path)} className="self-start">
          {t.drop}
        </Chip>
      )}
    </div>
  );
}

/** Where the trace is while it plays. */
function Cursor({ wide }: { wide: number }) {
  const atMs = useTraceRun((s) => s.atMs);
  if (atMs === undefined) return null;
  return <span data-cursor className="absolute inset-y-0 w-0.5 -translate-x-1/2 rounded-full bg-ink" style={{ left: `${(atMs / wide) * 100}%` }} />;
}

/** One drawing of all the calls: when each one starts, what it takes and which ones make the total. */
export function CallWaterfall({ trace, bars: { rows, totalMs }, locked, say, nameOf, wayOf, latency }: WaterfallProps) {
  const t = casesPanelTexts().traces;
  const chosen = useOpenTrace((s) => s.chosen);
  const isPlaying = useTraceRun((s) => s.isOn);
  const list = useRef<HTMLUListElement>(null);
  const [pull, setPull] = useState<Pull>();
  const wide = pull?.wide ?? widthMs(totalMs, trace.limitMs);
  const share = (ms: number): number => Math.min(100, (ms / wide) * 100);

  const pulledAt = (e: globalThis.PointerEvent): number => (pull ? pulledMs(pull.fromMs, (e.clientX - pull.x) * pull.msPerPx) : 0);
  const leave = (): void => {
    setPull(undefined);
    pullCall(undefined);
  };
  useHeldPointer(pull !== undefined, {
    move: (e) => pull && pullCall({ from: pull.way.from, to: pull.way.to, ms: pulledAt(e) }),
    drop: () => {
      // A press that does not move leaves the time as it is, also when it is not on a step.
      const { pulled } = useOpenTrace.getState();
      if (pulled && pulled.ms !== pull?.fromMs) dropPull(pulled);
      leave();
    },
    cancel: leave,
  });

  const onGrab = (key: string, way: Connection, fromMs: number) => (e: PointerEvent<HTMLElement>): void => {
    if (e.button !== 0 || pull) return;
    const width = (list.current?.clientWidth ?? 0) - NAMES - TIMES;
    e.currentTarget.focus({ preventScroll: true });
    e.preventDefault();
    e.stopPropagation();
    setPull({ key, way, x: e.clientX, fromMs, msPerPx: wide / Math.max(1, width), wide });
  };
  const onKeyDown = (edge: number, ms: number) => (e: KeyboardEvent): void => {
    const by = KEYS[e.key];
    if (by === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    const next = pulledMs(ms, by);
    if (next !== ms) setLatency(edge, next, e.repeat ? 'skip' : 'push');
  };

  return (
    <>
      <ul ref={list} aria-label={t.calls} className={`relative m-0 flex list-none flex-col p-0 ${pull ? 'select-none' : ''}`}>
        {rows.map((row) => {
          const { call, path, key, startMs, ms, decides } = row;
          const name = say(call);
          const ownMs = latency(call.from, call.to);
          const way = wayOf(call.from, call.to);
          const edge = way?.index;
          const isOpen = samePath(chosen, path);
          const time = edge === undefined ? t.noConnection : ownMs === undefined ? t.noTime : t.ms(inMs(ownMs));
          const start = share(startMs);
          const place: CSSProperties = { left: `${start}%`, width: `${Math.min(100 - start, share(ms))}%` };
          const moves = pull ? '' : MOVES;
          return (
            <li key={key} className="flex min-w-0 flex-col">
              <div className="group relative flex min-h-10 items-center pointer-coarse:min-h-11">
                <button
                  type="button"
                  data-call
                  aria-expanded={isOpen}
                  aria-label={t.about(name, time)}
                  onClick={(e) => {
                    // Safari does not give the keyboard to a pressed button, and Escape closes the call from it.
                    e.currentTarget.focus({ preventScroll: true });
                    chooseCall(isOpen ? undefined : path);
                  }}
                  className={`flex-none cursor-pointer rounded-lg pr-2 text-left text-[13px] leading-[1.15] font-bold after:absolute after:inset-0 after:rounded-lg after:transition-colors after:duration-150 group-hover:after:bg-ink/4 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-brand pointer-coarse:text-[14px] ${isOpen ? 'text-brand-dark' : 'text-ink'}`}
                  style={{ width: NAMES }}
                >
                  <span className="line-clamp-2 [overflow-wrap:anywhere]">{nameOf(call.to)}</span>
                  <span className="block truncate text-[11px] font-normal text-muted">{t.from(nameOf(call.from))}</span>
                </button>
                <div className="relative h-10 min-w-0 flex-1 pointer-coarse:h-11">
                  <span data-bar={key} data-decides={decides || undefined} title={decides ? t.decides : t.others} className={`absolute top-1/2 h-[18px] min-w-[3px] -translate-y-1/2 rounded-[3px_6px_6px_3px] ${moves} ${decides ? 'bg-ember' : 'bg-muted/55'}`} style={place} />
                  {!locked && !isPlaying && way && (
                    <span
                      role="slider"
                      tabIndex={0}
                      aria-label={t.pull(name)}
                      aria-valuemin={0}
                      aria-valuemax={LATENCY_MAX_MS}
                      aria-valuenow={ms}
                      aria-valuetext={time}
                      onPointerDown={onGrab(key, way, ownMs ?? 0)}
                      onKeyDown={onKeyDown(way.index, ownMs ?? 0)}
                      className={`absolute top-0 z-1 grid h-full w-9 -translate-x-1/2 cursor-ew-resize touch-none place-items-center rounded-lg focus-visible:outline-2 focus-visible:outline-brand ${moves}`}
                      style={{ left: `${Math.min(100, start + share(ms))}%` }}
                    >
                      <span className={`h-6 w-1.5 rounded-full bg-ink transition-[scale] duration-150 ease-grow ${pull?.key === key ? 'scale-y-125' : ''}`} />
                    </span>
                  )}
                </div>
                <span aria-hidden className={`flex-none text-right ${ownMs === undefined ? 'text-[12px] leading-tight text-muted' : 'font-mono text-[12.5px] font-bold text-ink tabular-nums'}`} style={{ width: TIMES }}>
                  {time}
                </span>
              </div>
              {isOpen && <CallEditor row={row} rows={rows} edge={edge} ownMs={ownMs} locked={locked} say={say} />}
            </li>
          );
        })}
        <li aria-hidden className="pointer-events-none absolute inset-y-0" style={SPACE}>
          {trace.limitMs !== undefined && <span data-limit className={`absolute inset-y-0 border-l-2 border-dashed border-brand ${pull ? '' : MOVES}`} style={{ left: `${share(trace.limitMs)}%` }} />}
          <Cursor wide={wide} />
        </li>
      </ul>
      {rows.length > 1 && (
        <p className="m-0 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted">
          <Key className="bg-ember">{t.decides}</Key>
          {rows.some(({ decides }) => !decides) && <Key className="bg-muted/55">{t.others}</Key>}
        </p>
      )}
    </>
  );
}

const Key = ({ className, children }: { className: string; children: string }) => (
  <span className="inline-flex items-center gap-1.5">
    <span aria-hidden className={`h-2.5 w-4 rounded-[2px_4px_4px_2px] ${className}`} />
    {children}
  </span>
);

/** The most that the whole trace may take. */
export function LimitField({ limitMs, totalMs, locked, onChange }: { limitMs: number | undefined; totalMs: number; locked: boolean; onChange: (limitMs: number | null, isRepeat: boolean) => void }) {
  const t = casesPanelTexts().traces;
  const hurry = useHurry();
  // Without a limit the first press gives one that the calls are within.
  const rest = Math.min(LATENCY_MAX_MS, Math.ceil(totalMs / LIMIT_STEP_MS) * LIMIT_STEP_MS);
  const value = limitMs ?? rest;
  return (
    <div className="flex items-center gap-1">
      <div className="min-w-0 flex-1">
        <Stepper
          label={t.limit}
          less={t.lessLimit}
          more={t.moreLimit}
          shown={limitMs === undefined ? t.noLimit : t.ms(inMs(limitMs))}
          value={value}
          min={limitMs === undefined ? rest : LIMIT_STEP_MS}
          max={LATENCY_MAX_MS}
          step={LIMIT_STEP_MS}
          disabled={locked}
          onChange={(ms, isRepeat) => onChange(hurry(value, ms, isRepeat), isRepeat)}
        >
          <span className="flex items-center gap-2">
            <span aria-hidden className="h-7 flex-none border-l-2 border-dashed border-brand" />
            <span className="min-w-0">
              <b className="block">{t.limit}</b>
              <span className="block text-[12px] text-muted">{t.limitHint}</span>
            </span>
          </span>
        </Stepper>
      </div>
      {/* Its place is kept without a limit: else + moves from under the finger when the first one is set. */}
      {!locked && (
        <Chip
          glyph="close"
          aria-label={t.dropLimit}
          title={t.dropLimit}
          disabled={limitMs === undefined}
          onClick={() => onChange(null, false)}
          className={`${SQUARE} ${QUIET} ${limitMs === undefined ? 'invisible' : ''}`}
        />
      )}
    </div>
  );
}
const LIMIT_STEP_MS = 10;
