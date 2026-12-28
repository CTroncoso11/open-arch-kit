import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { uiLang } from 'oak-format/engine/i18n/lang.js';
import { playTexts } from 'oak-format/engine/i18n/play.js';
import type { PlayedStep, PlayedTimeline } from 'oak-format/engine/motion/types.js';
import { islePlayerTexts } from '../../../../../src/i18n/isle-player.ts';
import { Glyph, type GlyphName } from '../../ui/Glyph';
import { controlClass } from '../../ui/Isle';
import { stepAt, type Playback } from './playback';

interface Seen {
  ms: number;
  playing: boolean;
}

const NOTHING: Seen = { ms: 0, playing: false };
const NO_TIMELINE: PlayedTimeline = { steps: [], totalMs: 0, loop: false };

const seenIn = (playback: Playback | undefined): Seen => (playback ? { ms: playback.tick(), playing: playback.playing } : NOTHING);

/** The time of what plays, at each frame of the screen. */
export function usePlaybackTime(playback: Playback | undefined): Seen {
  const [seen, setSeen] = useState(() => seenIn(playback));
  useEffect(() => {
    let frame = 0;
    const look = (): void => {
      const next = seenIn(playback);
      setSeen((old) => (old.ms === next.ms && old.playing === next.playing ? old : next));
      if (playback) frame = requestAnimationFrame(look);
    };
    look();
    return () => cancelAnimationFrame(frame);
  }, [playback]);
  return seen;
}

const TIME_STEP = 10;
/**
 * The time as the slider can say it. With any other one, React puts it back after the first event of a press, the slider
 * rounds it, and the event that ends the press takes that rounded old time as a new one.
 */
const onSlider = (ms: number, totalMs: number): number => Math.min(Math.round(ms / TIME_STEP), Math.floor(totalMs / TIME_STEP)) * TIME_STEP;

/** Always with one decimal: a time that grows and shrinks moves what is beside it. */
const seconds = (ms: number): string => (ms / 1000).toLocaleString(uiLang(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** More dots than these would be a line. */
const MAX_DOTS = 24;

interface ScrubberProps {
  steps: readonly PlayedStep[];
  ms: number;
  totalMs: number;
  disabled: boolean;
  /** In a row of its own it takes what the others leave. */
  grows: boolean;
  onSeek: (ms: number) => void;
}

/** The time as a line with a dot where each step starts. The slider that moves it lies over it: its thumb is as wide as the room at the ends of the line. */
function Scrubber({ steps, ms, totalMs, disabled, grows, onSeek }: ScrubberProps) {
  const t = playTexts();
  const share = (at: number): string => `${totalMs > 0 ? Math.min(100, (at / totalMs) * 100) : 0}%`;
  return (
    <div className={`relative h-10 min-w-[76px] rounded-xl has-focus-visible:outline-2 has-focus-visible:outline-lime pointer-coarse:h-11 ${grows ? 'flex-[1_1000_76px]' : 'w-[170px] shrink-[1000]'}`}>
      <div aria-hidden className={`pointer-events-none absolute inset-x-1.5 top-1/2 ${disabled ? 'opacity-50' : ''}`}>
        <span className="absolute inset-x-0 -top-0.5 h-1 rounded-full bg-on-bar/25" />
        <span data-passed="" className="absolute -top-0.5 left-0 h-1 rounded-full bg-ember" style={{ width: share(ms) }} />
        {steps.length > 1 &&
          steps.length <= MAX_DOTS &&
          steps.map(({ startMs }) => <span key={startMs} data-step-dot="" className={`absolute -top-1 -ml-1 size-2 rounded-full transition-colors duration-200 ${ms >= startMs && totalMs > 0 ? 'bg-[#ffc280]' : 'bg-[#8a7d71]'}`} style={{ left: share(startMs) }} />)}
      </div>
      <input
        type="range"
        aria-label={t.time}
        aria-valuetext={t.seconds(seconds(ms), seconds(totalMs))}
        min={0}
        max={totalMs}
        step={TIME_STEP}
        value={onSlider(ms, totalMs)}
        disabled={disabled}
        onChange={(e) => onSeek(e.currentTarget.valueAsNumber)}
        className="absolute inset-0 m-0 size-full cursor-pointer touch-none appearance-none opacity-0 disabled:cursor-default [&::-moz-range-thumb]:size-3 [&::-moz-range-thumb]:border-0 [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none"
      />
    </div>
  );
}

interface PressProps {
  label: string;
  glyph: GlyphName;
  disabled: boolean;
  onPress: () => void;
}

const Press = ({ label, glyph, disabled, onPress }: PressProps) => (
  <button type="button" aria-label={label} data-tip={label} disabled={disabled} onClick={onPress} className={controlClass('dock')}>
    <Glyph name={glyph} />
  </button>
);

interface PlaybackControlsProps {
  playback: Playback | undefined;
  timeline: PlayedTimeline | undefined;
  /** The name of each step. */
  labels?: readonly string[];
  /** What it says while there is no time to show. */
  idle?: string;
  rows?: 1 | 2;
  /** With very little width, what is not a must goes after `more`. */
  isTiny?: boolean;
  width?: number;
  speed?: ReactNode;
  more?: ReactNode;
  close?: ReactNode;
  busy?: boolean;
  root?: Ref<HTMLDivElement>;
}

/** Play, stop, the time and the steps of what plays. Only this is drawn at each frame: what it is given stays as it is. */
export function PlaybackControls({ playback, timeline = NO_TIMELINE, labels = [], idle = '', rows = 1, isTiny = false, width, speed, more, close, busy = false, root }: PlaybackControlsProps) {
  const { ms, playing } = usePlaybackTime(playback);
  const { steps, totalMs } = timeline;
  const t = playTexts();
  const still = !playback?.moves;
  const current = playback && stepAt(steps, ms);
  const hasSteps = current !== undefined && steps.length > 1;
  const label = current === undefined ? undefined : labels[current] || steps[current]?.label;
  const count = hasSteps ? islePlayerTexts().step(current + 1, steps.length) : undefined;
  const time = t.seconds(seconds(ms), seconds(totalMs));
  // A phone has no width for a whole line: the name goes alone in the first one.
  const [title, detail] = rows === 2 && count && label ? [label, `${count} · ${seconds(ms)} s`] : [count && (label ? `${count}: ${label}` : count), time];
  const goTo = (index: number): void => {
    const target = steps[index];
    if (target) playback?.seek(target.startMs);
  };

  const moves = (
    <div className="flex flex-none items-center gap-0.5">
      <Press label={t.previousStep} glyph="prev" disabled={still || !current} onPress={() => goTo((current ?? 0) - 1)} />
      <Press label={playing ? t.pause : t.play} glyph={playing ? 'pause' : 'play'} disabled={still} onPress={() => (playing ? playback?.pause() : playback?.play())} />
      <Press label={t.nextStep} glyph="next" disabled={still || current === undefined || current >= steps.length - 1} onPress={() => goTo((current ?? 0) + 1)} />
    </div>
  );
  const scrubber = (
    <Scrubber
      steps={steps}
      ms={ms}
      totalMs={totalMs}
      disabled={still}
      grows={rows === 2}
      onSeek={(to) => {
        playback?.pause();
        playback?.seek(to);
      }}
    />
  );
  const text = (
    <p className={`m-0 flex min-w-[78px] flex-col justify-center px-1.5 text-[12.5px] leading-[1.35] ${rows === 1 ? 'w-[148px] shrink-[1000]' : 'flex-1'}`}>
      {playback ? (
        <>
          {title && (
            <span data-tip={title} className="truncate">
              {title}
            </span>
          )}
          <span className={`truncate tabular-nums ${title ? 'text-[11px] opacity-70' : ''}`}>{detail}</span>
        </>
      ) : (
        <span className="truncate opacity-80">{idle}</span>
      )}
    </p>
  );
  const only = (
    <button type="button" aria-label={t.onlyStep} data-tip={t.onlyStep} disabled={still || !hasSteps} onClick={() => current !== undefined && playback?.only(current)} className={controlClass('dock')}>
      <svg viewBox="0 0 20 20" aria-hidden className="block size-5 flex-none fill-none stroke-current" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
        <path d="M6 4H3.5v12H6M14 4h2.5v12H14M8.5 7l4.5 3-4.5 3z" />
      </svg>
    </button>
  );
  const group = { ref: root, role: 'group', tabIndex: -1, 'aria-label': t.controls, 'aria-busy': busy, 'data-player': 'controls' } as const;

  if (rows === 2)
    return (
      <div {...group} style={{ width }} className="flex max-w-full min-w-0 flex-col gap-1 outline-none">
        <div className="flex min-w-0 items-center gap-0.5">
          {moves}
          {text}
          {!isTiny && only}
          {!isTiny && speed}
          {close}
        </div>
        <div className="flex min-w-0 items-center gap-1">
          {scrubber}
          <Strip>
            {more}
            {isTiny && only}
            {isTiny && speed}
          </Strip>
        </div>
      </div>
    );
  return (
    <div {...group} style={{ maxWidth: width }} className="flex min-w-0 items-center gap-1 outline-none">
      {moves}
      {scrubber}
      {text}
      {only}
      {speed}
      <Strip>{more}</Strip>
      {close}
    </div>
  );
}

/** What does not fit goes under its edge, which fades, and a finger moves it. */
function Strip({ children }: { children: ReactNode }) {
  const strip = useRef<HTMLDivElement>(null);
  const [isCut, setCut] = useState(false);
  useEffect(() => {
    const el = strip.current;
    if (!el) return;
    const look = (): void => setCut(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
    look();
    el.addEventListener('scroll', look, { passive: true });
    const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(look) : undefined;
    for (const seen of [el, ...el.children]) sizes?.observe(seen);
    return () => {
      el.removeEventListener('scroll', look);
      sizes?.disconnect();
    };
  }, []);
  return (
    <div ref={strip} className={`flex min-w-0 flex-[0_1_auto] items-center gap-0.5 overflow-x-auto overscroll-x-contain [scrollbar-width:none] ${isCut ? '[mask-image:linear-gradient(90deg,#000_calc(100%-36px),transparent)]' : ''}`}>
      {children}
    </div>
  );
}
