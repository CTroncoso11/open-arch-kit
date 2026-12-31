import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { animationTexts } from 'oak-format/engine/i18n/animation.js';
import type { Action } from 'oak-format/engine/model/scene/data.js';
import { walkActions } from 'oak-format/engine/model/scene/walk.js';
import type { AnimateSpec, AnimateStep, MotionPreset } from 'oak-format/engine/motion/types.js';
import { diagramLocked, useCodec, useDoc, useParsedDoc, useView } from '../../../store/doc';
import { Checkbox } from '../../ui/Checkbox';
import { Glyph } from '../../ui/Glyph';
import { IconButton } from '../../ui/IconButton';
import { ActionIcon } from './ActionIcon';
import { samePlace, type ActionPlace } from './action-tree';
import { barOf, endingAt, GRID_MS, isSameTiming, movedTo, readSeconds } from './bars';
import { updateAction } from './edit-action';
import { useAnimate, useEditedPlace } from './edited-case';
import { presetOf, timesOf, useRoundSource, roundOf, type Round, type RoundSource } from './round';
import { animateOf } from './step-elements';
import { useStepNamer } from './step-focus';
import { Clock, CursorLine, placeOf, TimeCursor } from './TimeCursor';
import { actionId, stepId, useStepIds } from './step-ids';
import { tabFor, useAnimationPanel } from './store';
import { useTimeline, ZOOM_MAX } from './timeline-store';
import { stretchStep, useBarGesture, type BarGesture } from './useBarGesture';
import { sayAction, usePieces, type Pieces } from './usePieces';
import { usePlayhead, useSceneStage } from './useSceneStage';

const all = animationTexts();
const texts = all.timeline;

const LABEL_PX = 168;
const LABEL = 'sticky left-0 z-20 flex w-[168px] flex-none items-center gap-1.5 border-r border-line bg-white px-2 text-xs text-navy';
const ROW = 'flex h-7 border-b border-line/60 pointer-coarse:h-11';

/** A little time after the end, to stretch the last bar into it. */
const spanOf = (totalMs: number): number => Math.max(1000, totalMs + Math.max(400, totalMs * 0.08));

/** How wide the part with the time is, without zoom. */
function useTrackWidth(scroller: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(600);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = (): void => setWidth(Math.max(120, (el.clientWidth || 600 + LABEL_PX) - LABEL_PX));
    measure();
    if (typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [scroller]);
  return width;
}

/** Zooms with Ctrl and the wheel, and keeps the same instant under the pointer (or in the middle, with the buttons). */
function useTimeZoom(scroller: RefObject<HTMLElement | null>, widthPx: number): void {
  const zoom = useTimeline((s) => s.zoom);
  const before = useRef({ width: widthPx * zoom, x: undefined as number | undefined });
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onWheel = (e: WheelEvent): void => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      before.current.x = e.clientX - el.getBoundingClientRect().left - LABEL_PX;
      const state = useTimeline.getState();
      state.setZoom(state.zoom * Math.exp(-e.deltaY / 300));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [scroller]);
  useLayoutEffect(() => {
    const el = scroller.current;
    const width = widthPx * zoom;
    const { width: was, x = widthPx / 2 } = before.current;
    before.current = { width, x: undefined };
    if (el && was > 0 && was !== width) el.scrollLeft = ((el.scrollLeft + x) * width) / was - x;
  }, [scroller, widthPx, zoom]);
}

interface RowsProps {
  pieces: Pieces;
  locked: boolean;
  gesture: BarGesture;
}

interface BarProps extends RowsProps {
  action: Action;
  place: ActionPlace;
  time: { startMs: number; endMs: number };
}

function ActionBar({ action, place, time, pieces, locked, gesture }: BarProps) {
  const chosen = useTimeline((s) => samePlace(s.chosen, place));
  const { definitions: defined } = pieces;
  const bar = barOf(action, time, defined);
  const { spanMs } = gesture;
  const nudge = (e: KeyboardEvent): void => {
    const side = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (side === 0 || locked) return;
    e.preventDefault();
    e.stopPropagation();
    const by = side * GRID_MS * bar.scale;
    const timing = e.shiftKey ? endingAt(action, bar, bar.endMs + by, defined) : movedTo(bar, bar.bodyMs + by);
    if (!isSameTiming(action, timing)) updateAction(place, { ...timing }, 'coalesce');
  };
  const kind = all.actions.kinds[action.do];
  const what = `${kind}: ${sayAction(action, pieces)}`;
  return (
    <>
      {bar.bodyMs > bar.startMs && <span aria-hidden className="absolute top-1/2 h-px border-t border-dashed border-muted" style={{ left: placeOf(bar.startMs, spanMs), width: placeOf(bar.bodyMs - bar.startMs, spanMs) }} />}
      <button
        type="button"
        data-bar={`${place.step}/${place.path.join('.')}`}
        aria-pressed={chosen}
        aria-label={texts.bar(what, readSeconds(bar.bodyMs), readSeconds(bar.endMs - bar.bodyMs))}
        title={locked ? what : `${what}\n${texts.barHint}`}
        onClick={() => useTimeline.getState().choose(place)}
        onKeyDown={nudge}
        {...(locked ? {} : gesture.grip({ on: 'body', place }))}
        className={`absolute inset-y-1 min-w-1.5 touch-none overflow-hidden rounded border text-left text-[11px] whitespace-nowrap select-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand ${locked ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'} ${chosen ? 'border-brand bg-brand/25 text-navy' : 'border-brand/45 bg-brand/10 text-navy hover:bg-brand/20'}`}
        style={{ left: placeOf(bar.bodyMs, spanMs), width: placeOf(bar.endMs - bar.bodyMs, spanMs) }}
      >
        <span className="px-1.5">{readSeconds(bar.endMs - bar.bodyMs)}</span>
        {!locked && <span aria-hidden data-edge="" {...gesture.grip({ on: 'end', place })} className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize touch-none bg-brand/40 hover:bg-brand pointer-coarse:w-5" />}
      </button>
    </>
  );
}

interface StepRowsProps extends RowsProps {
  index: number;
  step: AnimateStep;
  title: string;
}

/** The round is another object at each move of a bar, but most steps are where they were. Of the gesture, a row uses its step, its place in the round and the scale. */
const isSameStep = (a: StepRowsProps, b: StepRowsProps): boolean =>
  a.index === b.index &&
  a.step === b.step &&
  a.title === b.title &&
  a.pieces === b.pieces &&
  a.locked === b.locked &&
  a.gesture.spanMs === b.gesture.spanMs &&
  JSON.stringify(a.gesture.round.steps[a.index]) === JSON.stringify(b.gesture.round.steps[b.index]);

/** A step, its length and a row for each one of its actions. */
const StepRows = memo(function StepRows({ index, step, title, pieces, locked, gesture }: StepRowsProps) {
  const { spec, round, spanMs } = gesture;
  const shown = round.steps[index];
  const times = timesOf(shown);
  const ids = useStepIds();
  const isTap = useEditedPlace()?.kind === 'tap';
  const chosen = useTimeline((s) => (s.chosen?.step === index ? s.chosen.path.join('.') : undefined));
  if (!shown) return null;
  const { definitions: defined } = pieces;
  const name = isTap ? texts.tap : texts.step(index + 1, title);
  return (
    <>
      <div className={`${ROW} bg-soft`}>
        <div className={`${LABEL} bg-soft! font-bold`}>
          <span title={name} className="truncate">
            {name}
          </span>
        </div>
        <div data-track="" className="relative min-w-0 flex-1">
          <span data-step={index} className="absolute inset-y-1.5 rounded border border-line bg-white" style={{ left: placeOf(shown.startMs, spanMs), width: placeOf(shown.holdMs, spanMs) }}>
            {!locked && !isTap && (
              <button
                type="button"
                aria-label={`${texts.stepEnd(index + 1)}: ${texts.seconds(readSeconds(shown.holdMs))}`}
                title={texts.stepEnd(index + 1)}
                onKeyDown={(e) => stretchStep({ spec, round, defined }, index, e)}
                {...gesture.grip({ on: 'step', step: index })}
                className="absolute inset-y-0 right-0 w-2 cursor-ew-resize touch-none rounded-r bg-line hover:bg-brand focus-visible:outline-2 focus-visible:outline-brand pointer-coarse:w-5"
              />
            )}
          </span>
        </div>
      </div>
      {walkActions(step.actions ?? []).map(({ action, path }) => {
        const key = path.join('.');
        const time = times.get(key);
        const what = sayAction(action, pieces);
        return (
          <div key={actionId(ids, { step: index, path }) ?? key} data-row={`${index}/${key}`} className={ROW}>
            <div className={`${LABEL} ${chosen === key ? 'text-brand-dark!' : ''}`} style={{ paddingLeft: 8 + (path.length - 1) * 10 }}>
              <ActionIcon kind={action.do} />
              <span title={what} className="truncate">
                {what}
              </span>
            </div>
            <div data-track="" className="relative min-w-0 flex-1">
              {time && <ActionBar action={action} place={{ step: index, path }} time={time} pieces={pieces} locked={locked} gesture={gesture} />}
            </div>
          </div>
        );
      })}
    </>
  );
}, isSameStep);

function Head({ round, error }: { round: Round; error: string | undefined }) {
  const { open, playing, snap, zoom } = useTimeline();
  const still = useTimeline((s) => s.atMs === undefined);
  const { setOpen, play, pause, seek, leave, setSnap, setZoom } = useTimeline.getState();
  return (
    <div className="flex flex-none flex-wrap items-center gap-1 px-1 py-1">
      <IconButton variant="ghost" label={open ? texts.hide : texts.show} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Glyph name="chevron" className={`size-4 transition-[rotate] duration-200 ease-grow ${open ? '' : '-rotate-90'}`} />
      </IconButton>
      <h2 className="m-0 text-xs font-bold text-navy">{texts.title}</h2>
      <IconButton label={texts.start} onClick={() => seek(0)}>
        <Glyph name="prev" className="size-4" />
      </IconButton>
      <IconButton label={playing ? texts.pause : texts.play} active={playing} onClick={() => (playing ? pause() : play())}>
        <Glyph name={playing ? 'pause' : 'play'} className="size-4" />
      </IconButton>
      <Clock totalMs={round.totalMs} />
      <IconButton label={texts.leave} disabled={still} onClick={leave}>
        <Glyph name="stop" className="size-4" />
      </IconButton>
      {error !== undefined && (
        <span role="alert" className="min-w-0 truncate text-xs text-risk" title={error}>
          {error}
        </span>
      )}
      <span className="flex-1" />
      {open && (
        <>
          <Checkbox label={texts.snap} title={texts.snapHint} checked={snap} onChange={setSnap} className="text-ink" />
          <IconButton label={texts.zoomOut} disabled={zoom <= 1} onClick={() => setZoom(zoom / 1.5)}>
            <Glyph name="zoomout" className="size-4" />
          </IconButton>
          <IconButton label={texts.zoomIn} disabled={zoom >= ZOOM_MAX} onClick={() => setZoom(zoom * 1.5)}>
            <Glyph name="zoomin" className="size-4" />
          </IconButton>
          <IconButton label={texts.zoomFit} disabled={zoom === 1} onClick={() => setZoom(1)}>
            <Glyph name="wide" className="size-4" />
          </IconButton>
        </>
      )}
    </div>
  );
}

function Tracks({ spec, source, round, locked }: { spec: AnimateSpec; source: RoundSource | undefined; round: Round; locked: boolean }) {
  const pieces = usePieces();
  const scroller = useRef<HTMLDivElement>(null);
  const zoom = useTimeline((s) => s.zoom);
  const width = useTrackWidth(scroller);
  useTimeZoom(scroller, width);
  const gesture = useBarGesture({ spec, source, round, spanMs: spanOf(round.totalMs), defined: pieces.definitions });
  const { spanMs } = gesture;
  const widthPx = width * zoom;
  const chosen = useTimeline((s) => s.chosen);
  const ids = useStepIds();
  const nameStep = useStepNamer(pieces);
  useEffect(() => {
    if (chosen) scroller.current?.querySelector(`[data-row="${chosen.step}/${chosen.path.join('.')}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [chosen]);
  const marks = useMemo(() => round.steps.map((step) => step.startMs), [round]);
  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-auto border-t border-line">
      <div className="relative" style={{ width: LABEL_PX + widthPx }}>
        <div className="sticky top-0 z-30 flex">
          <div className={`${LABEL} border-b border-b-line bg-soft! text-muted!`}>{texts.time}</div>
          <div className="min-w-0 flex-1">
            <TimeCursor totalMs={round.totalMs} spanMs={spanMs} widthPx={widthPx} marks={marks} scroller={scroller} labelPx={LABEL_PX} />
          </div>
        </div>
        <div className="pointer-events-none absolute inset-y-0 right-0" style={{ left: LABEL_PX }}>
          <CursorLine totalMs={round.totalMs} spanMs={spanMs} />
        </div>
        {(gesture.spec.steps ?? []).map((step, i) => (
          <StepRows key={stepId(ids, i) ?? i} index={i} step={step} title={step.label || nameStep(step, i).title} pieces={pieces} locked={locked} gesture={gesture} />
        ))}
      </div>
    </div>
  );
}

function Dock({ spec, preset, locked }: { spec: AnimateSpec; preset: MotionPreset; locked: boolean }) {
  const source = useRoundSource(preset);
  const round = useMemo(() => source && roundOf(source, spec), [source, spec]);
  const open = useTimeline((s) => s.open);
  const loop = spec.loop !== false;
  const totalMs = round?.totalMs ?? 0;
  const { error } = useSceneStage(preset, totalMs, loop);
  usePlayhead(totalMs, loop);
  if (!round) return null;
  return (
    <section aria-label={texts.title} className="relative flex max-h-[38vh] min-h-0 min-w-0 flex-col overflow-hidden rounded-t-[18px] border-t border-line bg-white shadow-isle">
      <Head round={round} error={error} />
      {open && <Tracks spec={spec} source={source} round={round} locked={locked} />}
    </section>
  );
}

/** Under the canvas while the animation is being edited: a row for each action, and a cursor that moves the drawing. */
export function Timeline() {
  const view = useView();
  const { type } = useParsedDoc() ?? {};
  const animate = useAnimate();
  const place = useEditedPlace();
  const hasSteps = useAnimationPanel((s) => tabFor(s.tab, type) === 'steps') || place !== undefined;
  const spec = useMemo(() => animateOf(animate), [animate]);
  const { editable } = useCodec();
  const picking = useTimeline((s) => s.pick !== undefined);
  const locked = useDoc(diagramLocked) || !editable;
  const preset = presetOf(spec, type);
  // The pulse has no instants to stop at: its waves do not last the same.
  if (!hasSteps || picking || view?.kind === 'file' || preset === 'pulse' || !spec.steps?.length) return null;
  return <Dock spec={spec} preset={preset} locked={locked} />;
}
