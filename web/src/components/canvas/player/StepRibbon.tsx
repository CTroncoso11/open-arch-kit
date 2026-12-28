import { useEffect, useRef, type KeyboardEvent, type RefObject } from 'react';
import { animationTexts } from 'oak-format/engine/i18n/animation.js';
import { casesPanelTexts } from '../../../../../src/i18n/cases-panel.ts';
import { useUi } from '../../../store/ui';
import { backOnEscape } from './panel-parts';
import { Glyph } from '../../ui/Glyph';
import { readSeconds } from './bars';
import { marksOf, PX_PER_MS, segmentsOf, timeIn, xAt, type Segment } from './ribbon';
import type { Round } from './round';
import { showStep, useStepNamer } from './step-focus';
import { stepId, useStepIds } from './step-ids';
import { askSteps, type StepsPlay } from './step-play';
import { TURN_MS } from './step-times';
import { useOpenStep, useTimeline } from './timeline-store';
import { stretchStep, useBarGesture } from './useBarGesture';
import { usePieces } from './usePieces';

/** The bar gesture counts the time by the width of a track: this one is a second wide, and the segments go on past it. */
const TRACK_MS = 1000;
/** Before the first segment and after the last one. */
const EDGE_PX = 12;
/** The part of a segment that must be seen when the strip follows something. */
const AHEAD_PX = 40;

/** Keeps `x` in sight, without moving what holds the strip. */
function reveal(view: HTMLElement | null, x: number, widthPx = 0): void {
  if (!view) return;
  if (x < view.scrollLeft + AHEAD_PX) view.scrollLeft = x - AHEAD_PX;
  else if (x + widthPx > view.scrollLeft + view.clientWidth - AHEAD_PX) view.scrollLeft = x + widthPx - view.clientWidth + AHEAD_PX;
}

/** Only this follows every frame while it plays. */
function Playhead({ segments, totalMs, scroller }: { segments: readonly Segment[]; totalMs: number; scroller: RefObject<HTMLElement | null> }) {
  const atMs = useTimeline((s) => s.atMs);
  const x = atMs === undefined ? undefined : xAt(segments, Math.min(atMs, totalMs));
  useEffect(() => {
    if (x !== undefined) reveal(scroller.current, x);
  }, [x, scroller]);
  return x === undefined ? null : (
    <span aria-hidden data-cursor="" className="pointer-events-none absolute -top-1 bottom-0 z-10 w-0.5 -translate-x-1/2 rounded-full bg-ink" style={{ left: x }}>
      <span className="absolute -top-0.5 left-1/2 size-2 -translate-x-1/2 rounded-full bg-ink" />
    </span>
  );
}

/** What is seen of a step in the row: its number, how long it takes and how far its packet goes. */
function StepSegment({ segment, at, name, isOpen, onOpen }: { segment: Segment; at: number; name: string; isOpen: boolean; onOpen: () => void }) {
  const { widthPx, travelPx, holdMs, startMs } = segment;
  const isLit = useTimeline((s) => s.playing && s.atMs !== undefined && s.atMs >= startMs && s.atMs < startMs + holdMs);
  const time = readSeconds(holdMs);
  const written = timeIn(widthPx, at + 1, time);
  return (
    <button
      type="button"
      aria-label={`${animationTexts().panel.step(at + 1, name)}, ${time} s`}
      aria-pressed={isOpen}
      data-lit={isLit || undefined}
      onClick={(e) => {
        onOpen();
        // Safari does not give the keyboard to a button that is pressed.
        e.currentTarget.focus({ preventScroll: true });
      }}
      className={`absolute inset-y-0 left-0 right-[3px] flex cursor-pointer items-center gap-1.5 overflow-hidden rounded-[13px] pb-1.5 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand ${written === undefined ? 'justify-center' : 'px-2'} ${isLit ? 'bg-ember text-on-ember' : isOpen ? 'bg-ink/14 text-ink shadow-[inset_0_0_0_2px_var(--color-brand)]' : 'bg-ink/8 text-ink'}`}
    >
      <b className="text-[14px] font-black tabular-nums">{at + 1}</b>
      {written !== undefined && <span className={`font-mono text-[12px] whitespace-nowrap ${isLit || isOpen ? '' : 'text-muted'}`}>{written}</span>}
      {travelPx > 0 && <span aria-hidden data-travel="" className={`absolute bottom-[5px] left-2 h-[3px] rounded-full ${isLit ? 'bg-on-ember' : 'bg-brand'}`} style={{ width: `max(4px, calc(${(travelPx / widthPx) * 100}% - 14px))` }} />}
    </button>
  );
}

interface RibbonProps {
  play: Pick<StepsPlay, 'spec' | 'source'>;
  locked: boolean;
}

function Ribbon({ play: { spec, source }, round, locked }: RibbonProps & { round: Round }) {
  const { steps: t } = casesPanelTexts();
  const { stepEnd } = animationTexts().timeline;
  const pieces = usePieces();
  const { definitions: defined } = pieces;
  const nameStep = useStepNamer(pieces);
  const ids = useStepIds();
  const open = useOpenStep();
  const scroller = useRef<HTMLDivElement>(null);
  const gesture = useBarGesture({ spec, source, round, spanMs: TRACK_MS, defined, turnMs: TURN_MS });
  const steps = gesture.spec.steps ?? [];
  const segments = segmentsOf(gesture.round, steps, defined);
  const end = segments.at(-1);
  const { totalMs } = gesture.round;

  const opened = open === undefined ? undefined : segments[open];
  const count = segments.length;
  useEffect(() => {
    if (opened) reveal(scroller.current, opened.x, opened.widthPx);
  }, [open, count]);

  const openAt = (at: number): void => {
    const ui = useUi.getState();
    if (ui.sheet === 'peek') ui.setSheet('half');
    const timeline = useTimeline.getState();
    timeline.leave();
    timeline.openStep(at);
    showStep(steps[at]);
  };
  const leave = (e: KeyboardEvent<HTMLElement>): void => {
    if (open !== undefined) backOnEscape(e, scroller.current?.querySelector<HTMLElement>(`[data-segment="${open}"] > button`), () => useTimeline.getState().openStep(undefined));
  };
  return (
    <div role="group" aria-label={t.ribbon} onKeyDown={leave} className="flex min-w-0 items-start gap-1 pr-2 pb-1.5">
      <div ref={scroller} className="min-w-0 flex-1 overflow-x-auto overscroll-x-contain [scrollbar-width:none]">
        <div className="relative h-[68px]" style={{ width: (end ? end.x + end.widthPx : 0) + EDGE_PX * 2 }}>
          <div data-track="" className="absolute top-1.5" style={{ left: EDGE_PX, width: TRACK_MS * PX_PER_MS }}>
            <div className="relative h-11">
              {segments.map((segment, i) => {
                const step = steps[i];
                const name = step ? nameStep(step, i).title : '';
                const held = gesture.held?.on === 'step' && gesture.held.step === i;
                return (
                  <div key={stepId(ids, i) ?? i} data-segment={i} className="absolute inset-y-0" style={{ left: segment.x, width: segment.widthPx }}>
                    <StepSegment segment={segment} at={i} name={name} isOpen={open === i} onOpen={() => openAt(i)} />
                    {!locked && (
                      <button
                        type="button"
                        aria-label={`${stepEnd(i + 1)}: ${readSeconds(segment.holdMs)} s`}
                        title={stepEnd(i + 1)}
                        onKeyDown={(e) => stretchStep({ spec, round, defined }, i, e)}
                        {...gesture.grip({ on: 'step', step: i })}
                        className={`group absolute inset-y-0 -right-2 z-[1] grid w-6 cursor-ew-resize touch-none place-items-center rounded-lg focus-visible:outline-2 focus-visible:outline-brand ${held ? 'text-brand' : 'text-ink/35'}`}
                      >
                        <span aria-hidden className="h-5 w-[3px] rounded-full bg-current transition-colors duration-150 group-hover:text-brand" />
                      </button>
                    )}
                  </div>
                );
              })}
              <Playhead segments={segments} totalMs={totalMs} scroller={scroller} />
            </div>
            {marksOf(segments, totalMs).map(({ ms, x }) => (
              <span key={ms} aria-hidden className="absolute top-[47px] -translate-x-1/2 text-[11px] leading-4 whitespace-nowrap text-muted tabular-nums" style={{ left: x }}>
                {readSeconds(ms)}
              </span>
            ))}
          </div>
        </div>
      </div>
      {!locked && (
        <button
          type="button"
          aria-label={t.add}
          title={t.add}
          onClick={askSteps}
          className="mt-1.5 grid size-11 flex-none cursor-pointer place-items-center rounded-[15px] bg-ember text-on-ember transition-[background-color,scale] duration-200 ease-grow active:scale-96 focus-visible:outline-2 focus-visible:outline-brand"
        >
          <Glyph name="add" />
        </button>
      )}
    </div>
  );
}

/** The steps in a row over the panel of a phone, each one as wide as its time: a press opens it, and its right edge changes its pause. */
export function StepRibbon({ play, locked }: { play: StepsPlay; locked: boolean }) {
  return play.round ? <Ribbon play={play} round={play.round} locked={locked} /> : null;
}

