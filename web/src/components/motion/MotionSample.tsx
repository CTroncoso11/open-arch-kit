import { useId, type CSSProperties } from 'react';
import type { MotionDefinition } from 'oak-format/engine/model/scene/data.js';
import { valueAt, type Frames } from './frames';
import { SAMPLE_SIZE, motionSampleCss } from '../../../../src/scene/sample.ts';

interface MotionSampleProps {
  /** With its final colours (`finalMotion`). */
  motion: MotionDefinition;
  playing: boolean;
  /** Where a stopped sample is, from 0 to 100; without it the box is at rest. */
  at?: number;
  /** For who cannot see it; without it the sample is only decoration. */
  label?: string;
  className?: string;
}

/** The end of a round is also the start of the next one, so a stopped sample stays a moment before it. */
const BEFORE_END = 0.9999;

/** A stopped sample shows the blur and the glow of its point; the one that plays is drawn with them. */
function filterAt(frames: Frames, at: number | undefined): CSSProperties | undefined {
  if (at === undefined) return undefined;
  const [blur, glow] = [Number(valueAt(frames, 'blur', at)), Number(valueAt(frames, 'glow', at))];
  const filter = [...(blur > 0 ? [`blur(${blur}px)`] : []), ...(glow > 0 ? [`drop-shadow(0 0 ${glow}px currentColor)`] : [])].join(' ');
  return filter ? { filter } : undefined;
}

/** One small box that plays an animation without end, or that stays in one of its points. */
export function MotionSample({ motion, playing, at, label, className = 'h-8 w-12' }: MotionSampleProps) {
  const name = `oak-sample-${useId().replace(/\W/g, '')}`;
  const moves = playing || at !== undefined;
  const stop = playing || at === undefined ? '' : `.${name},.${name} *{animation-play-state:paused!important;animation-delay:${-Math.round(motion.durationMs * (at / 100) * BEFORE_END * 100) / 100}ms!important}`;
  return (
    <svg
      viewBox="0 0 96 64"
      {...(label === undefined ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label })}
      data-playing={playing}
      data-at={playing ? undefined : at}
      className={`flex-none overflow-hidden rounded-sm border border-line bg-[#fff] ${className}`}
    >
      {moves && <style>{motionSampleCss(motion, name) + stop}</style>}
      {/* A stopped point can hide the box or take it away: its place at rest is always in sight. */}
      {!playing && at !== undefined && <rect x="24" y="18" width={SAMPLE_SIZE.width} height={SAMPLE_SIZE.height} rx="4" fill="none" stroke="#8f867c" strokeDasharray="3 2.5" />}
      <g className={name} style={filterAt(motion.frames, playing ? undefined : at)}>
        <rect x="24" y="18" width={SAMPLE_SIZE.width} height={SAMPLE_SIZE.height} rx="4" fill="#fbf3ea" stroke="#3a332c" strokeWidth="1.6" />
        <text x="48" y="36.5" textAnchor="middle" fontSize="13" fontWeight="700" fill="#3a332c">
          Aa
        </text>
      </g>
    </svg>
  );
}
