import { useRef, useState, type PointerEvent } from 'react';
import { motionPanelTexts } from '../../../../src/i18n/motion-panel.ts';
import { EASE_TIME_MAX, EASE_TIME_MIN } from 'oak-format/engine/model/limits.js';
import type { Curve } from '../ui/EasePicker';

const SIDE = 100;
/** The least that is on screen, to each side of the start (0) and the end (1) of the change. */
const LOW = -0.3;
const HIGH = 1.6;
const MARGIN = 0.1;
const WIDTH = 1 + 2 * MARGIN;
const HANDLES = [0, 1] as const;
type Handle = (typeof HANDLES)[number];

const within = (min: number, max: number, n: number): number => Math.min(max, Math.max(min, Number(n.toFixed(2))));
const handleOf = ([x1, y1, x2, y2]: Curve, handle: Handle): [number, number] => (handle === 0 ? [x1, y1] : [x2, y2]);
const withHandle = ([x1, y1, x2, y2]: Curve, handle: Handle, x: number, y: number): Curve => (handle === 0 ? [x, y, x2, y2] : [x1, y1, x, y]);

interface CurvePadProps {
  curve: Curve;
  /** While a handle moves, so the sample moves with it; undefined when the drag is left without a change. */
  onDraft: (curve: Curve | undefined) => void;
  onChange: (curve: Curve) => void;
}

/** The curve of a change with a handle for each end to drag: time to the right, the change upwards. The numbers next to it do the same with the keyboard. */
export function CurvePad({ curve, onDraft, onChange }: CurvePadProps) {
  const pad = useRef<SVGSVGElement>(null);
  /** `start` keeps the size of the pad while a handle moves. */
  const [drag, setDrag] = useState<{ handle: Handle; start: Curve; curve: Curve }>();
  const shown = drag?.curve ?? curve;
  const [, y1, , y2] = drag?.start ?? curve;
  const high = Math.max(HIGH, y1, y2);
  const low = Math.min(LOW, y1, y2);
  const top = high + MARGIN;
  const height = top - low + MARGIN;
  const px = (x: number): number => x * SIDE;
  const py = (y: number): number => (1 - y) * SIDE;

  const pull = (e: PointerEvent, handle: Handle): void => {
    const box = pad.current?.getBoundingClientRect();
    if (!drag || !box || box.width === 0 || box.height === 0) return;
    const x = ((e.clientX - box.left) / box.width) * WIDTH - MARGIN;
    const y = top - ((e.clientY - box.top) / box.height) * height;
    const next = withHandle(shown, handle, within(EASE_TIME_MIN, EASE_TIME_MAX, x), within(low, high, y));
    setDrag({ ...drag, curve: next });
    onDraft(next);
  };
  const leave = (keep: boolean): void => {
    if (!drag) return;
    setDrag(undefined);
    onDraft(undefined);
    if (keep && drag.curve.some((n, i) => n !== drag.start[i])) onChange(drag.curve);
  };
  const [from1, from2] = [handleOf(shown, 0), handleOf(shown, 1)];
  return (
    <svg
      ref={pad}
      aria-hidden
      viewBox={[-MARGIN * SIDE, py(top), WIDTH * SIDE, height * SIDE].map(Math.round).join(' ')}
      style={{ aspectRatio: `${WIDTH} / ${height}` }}
      className="w-24 flex-none touch-none rounded border border-line bg-soft text-blue"
      fill="none"
    >
      <title>{motionPanelTexts().curve}</title>
      <rect x="0" y="0" width={SIDE} height={SIDE} className="fill-white stroke-line" strokeWidth="1.5" />
      <g className="stroke-steel" strokeWidth="1.5">
        <path d={`M0 ${SIDE}L${px(from1[0])} ${py(from1[1])}`} />
        <path d={`M${SIDE} 0L${px(from2[0])} ${py(from2[1])}`} />
      </g>
      <path data-curve d={`M0 ${SIDE}C${px(from1[0])} ${py(from1[1])} ${px(from2[0])} ${py(from2[1])} ${SIDE} 0`} stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
      {HANDLES.map((handle) => {
        const [x, y] = handleOf(shown, handle);
        return (
          <g
            key={handle}
            data-handle={handle}
            className="cursor-grab active:cursor-grabbing"
            onPointerDown={(e) => {
              if (e.button !== 0 || e.currentTarget.closest('fieldset:disabled')) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              setDrag({ handle, start: curve, curve });
            }}
            onPointerMove={(e) => drag?.handle === handle && pull(e, handle)}
            onPointerUp={() => leave(true)}
            onPointerCancel={() => leave(false)}
          >
            <circle cx={px(x)} cy={py(y)} r="16" fill="transparent" />
            <circle cx={px(x)} cy={py(y)} r="6.5" className="fill-action stroke-white" strokeWidth="2.5" />
          </g>
        );
      })}
    </svg>
  );
}
