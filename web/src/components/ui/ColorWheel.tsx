import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { channels, opaqueHex, toHex } from 'oak-format/engine/specs/color.js';
import { codeColorTexts } from '../../../../src/i18n/code-color.ts';

/** The tone in degrees; how strong and how light it is, from 0 to 1. */
interface Hsv {
  h: number;
  s: number;
  v: number;
}

const FULL = 360;
const BYTE = 255;

/** A grey has no tone, and black has no strength: they keep those of `like`. */
function hsvOf(hex: string, like: Hsv = { h: 0, s: 0, v: 0 }): Hsv {
  const [r, g, b] = channels(hex);
  const max = Math.max(r, g, b);
  const span = max - Math.min(r, g, b);
  if (max === 0) return { ...like, v: 0 };
  const sixth = span === 0 ? undefined : max === r ? ((g - b) / span + 6) % 6 : max === g ? (b - r) / span + 2 : (r - g) / span + 4;
  return { h: sixth === undefined ? like.h : sixth * 60, s: span / max, v: max / BYTE };
}

function hexOf({ h, s, v }: Hsv): string {
  const part = (n: number): number => {
    const k = (n + h / 60) % 6;
    return BYTE * v * (1 - s * Math.max(0, Math.min(k, 4 - k, 1)));
  };
  return toHex([part(5), part(3), part(1)]);
}

const unit = (n: number): number => Math.min(1, Math.max(0, n));
export const around = (degrees: number): number => ((degrees % FULL) + FULL) % FULL;
/** To turn the tone of a grey or of black has to be seen. */
const lively = ({ h, s, v }: Hsv): Hsv => ({ h, s: s < 0.08 ? 0.6 : s, v: v < 0.12 ? 0.7 : v });

const ARROWS: Readonly<Record<string, readonly [x: number, y: number]>> = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
const TURN = 4;
const SHADE = 0.03;
/** With Shift. */
const FASTER = 5;

/** `onAt`: where the pointer is in the box, from 0 to 1. `onStep`: an arrow key. */
function dragged(onAt: (x: number, y: number) => void, onStep: (x: number, y: number) => void) {
  const move = (e: PointerEvent<HTMLElement>): void => {
    const { left, top, width, height } = e.currentTarget.getBoundingClientRect();
    if (width > 0 && height > 0) onAt((e.clientX - left) / width, (e.clientY - top) / height);
  };
  return {
    onPointerDown: (e: PointerEvent<HTMLElement>): void => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      e.currentTarget.focus({ preventScroll: true });
      move(e);
    },
    onPointerMove: (e: PointerEvent<HTMLElement>): void => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) move(e);
    },
    onKeyDown: (e: KeyboardEvent<HTMLElement>): void => {
      const step = ARROWS[e.key];
      if (!step) return;
      e.preventDefault();
      const times = e.shiftKey ? FASTER : 1;
      onStep(step[0] * times, step[1] * times);
    },
  };
}

const RING =
  "absolute inset-0 cursor-pointer touch-none rounded-full before:absolute before:inset-0 before:rounded-full before:bg-[conic-gradient(#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)] before:content-[''] before:[mask:radial-gradient(closest-side,transparent_calc(100%-var(--ring)-.5px),#000_calc(100%-var(--ring)),#000_calc(100%-.5px),transparent)]";
const SQUARE =
  'absolute inset-0 m-auto size-[78px] cursor-crosshair touch-none rounded-[5px] bg-[linear-gradient(to_top,#000,transparent),linear-gradient(to_right,#fff,var(--hue))] shadow-[inset_0_0_0_1px_rgba(40,22,8,.1)] pointer-coarse:size-[80px]';
const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand';
const KNOB = 'pointer-events-none absolute size-[15px] -translate-1/2 rounded-full border-2 border-[#fff] shadow-[0_0_0_.5px_rgba(0,0,0,.35),0_1px_3px_rgba(0,0,0,.4)] pointer-coarse:size-[22px]';

interface ColorWheelProps {
  hex: string;
  /** With the solid colour, `#rrggbb`, while it moves. */
  onChange: (hex: string) => void;
}

/** Any colour by hand: its tone in the ring, and in the square how strong (to the right) and how light (up) it is. */
export function ColorWheel({ hex, onChange }: ColorWheelProps) {
  const texts = codeColorTexts();
  const solid = opaqueHex(hex);
  const [held, setHeld] = useState(() => hsvOf(solid));
  // The hex forgets the tone of a grey: what was chosen here stays while it gives this same colour.
  const now = hexOf(held) === solid ? held : hsvOf(solid, held);
  const { h, s, v } = now;
  const put = (next: Hsv): void => {
    setHeld(next);
    onChange(hexOf(next));
  };
  const ring = dragged(
    (x, y) => put(lively({ ...now, h: around((Math.atan2(x - 0.5, 0.5 - y) * 180) / Math.PI) })),
    (x, y) => put(lively({ ...now, h: around(h + (x + y) * TURN) })),
  );
  const square = dragged(
    (x, y) => put({ h, s: unit(x), v: 1 - unit(y) }),
    (x, y) => put({ h, s: unit(s + x * SHADE), v: unit(v + y * SHADE) }),
  );
  const angle = (h * Math.PI) / 180;
  const hue: Record<string, string> = { '--hue': `hsl(${h} 100% 50%)` };
  const [strong, light] = [Math.round(s * 100), Math.round(v * 100)];
  return (
    <div style={hue} className="relative size-[148px] flex-none [--ring:13px] pointer-coarse:size-[156px] pointer-coarse:[--ring:18px]">
      <div role="slider" tabIndex={0} aria-label={texts.hue} aria-valuemin={0} aria-valuemax={FULL} aria-valuenow={Math.round(h)} aria-valuetext={`${Math.round(h)}°`} {...ring} className={`${RING} ${FOCUS}`}>
        <i aria-hidden className={`${KNOB} bg-(--hue)`} style={{ left: `calc(50% + ${Math.sin(angle)} * (50% - var(--ring) / 2))`, top: `calc(50% - ${Math.cos(angle)} * (50% - var(--ring) / 2))` }} />
      </div>
      <div role="slider" tabIndex={0} aria-label={texts.shade} aria-valuemin={0} aria-valuemax={100} aria-valuenow={strong} aria-valuetext={texts.shadeNow(strong, light)} {...square} className={`${SQUARE} ${FOCUS}`}>
        <i aria-hidden className={KNOB} style={{ left: `${s * 100}%`, top: `${100 - v * 100}%`, background: solid }} />
      </div>
    </div>
  );
}
