import { CARRY_EVERY_MAX_MS, CARRY_EVERY_MIN_MS, GRADIENT_ANGLE_MAX, HEAD_SIZE_MAX, HEAD_SIZE_MIN, MOTION_MAX_MS, MOTION_MIN_MS, PACKET_SIZE_MAX, PACKET_SIZE_MIN, RADIUS_MAX, REPEAT_MAX, SCALE_MAX, SCENE_MAX_MS, SHADOW_BLUR_MAX, SHADOW_SHIFT_MAX, SHIFT_MAX, TURN_MAX } from 'oak-format/engine/model/limits.js';
import { WEIGHT_MAX, WEIGHT_MIN } from 'oak-format/engine/model/kinds.js';
import { LATENCY_MAX_MS } from 'oak-format/engine/model/data/trace-rules.js';
import { BURST_MAX, BURST_MIN, CAMERA_ZOOM_MAX, CAMERA_ZOOM_MIN } from 'oak-format/engine/model/scene/rules.js';
import { FONT_SIZE_MAX, FONT_SIZE_MIN } from 'oak-format/engine/specs/font-size.js';
import { ROTATE_LIMIT } from 'oak-format/engine/specs/style.js';
import type { codePlayTexts } from '../../../../../src/i18n/code-play.ts';

/** A number of the text that can be tuned; each one has its name in the texts. */
export type NumberKind = keyof ReturnType<typeof codePlayTexts>['numbers'];
export type NumberUnit = 'ms' | '%' | '';
export type Limits = readonly [min: number, max: number];

export interface NumberRange {
  unit: NumberUnit;
  /** What the engine takes. */
  limits: Limits;
  /** Where a slider is easy to use. */
  easy: Limits;
  step: number;
  /** It has no decimals. */
  isWhole: boolean;
}

const time = (limits: Limits, easy: Limits, step = 50): NumberRange => ({ unit: 'ms', limits, easy, step, isWhole: true });
const part = (limits: Limits, easy: Limits, step: number): NumberRange => ({ unit: '', limits, easy, step, isWhole: false });
const whole = (limits: Limits, easy: Limits): NumberRange => ({ unit: '', limits, easy, step: 1, isWhole: true });

const SIDE = part([-SCALE_MAX, SCALE_MAX], [-2, 2], 0.05);
const SHIFT = part([-SHIFT_MAX, SHIFT_MAX], [-40, 40], 1);
const SHADOW_SHIFT = part([-SHADOW_SHIFT_MAX, SHADOW_SHIFT_MAX], [-24, 24], 1);
const REPEAT = whole([1, REPEAT_MAX], [1, 5]);
const SHARE = part([0, 1], [0, 1], 0.05);

export const RANGES: Readonly<Record<NumberKind, NumberRange>> = {
  animate: time([1, Infinity], [100, 20_000], 100),
  hold: time([1, Infinity], [100, 8000]),
  over: time([0, SCENE_MAX_MS], [100, 3000]),
  delay: time([0, SCENE_MAX_MS], [0, 3000]),
  every: time([1, SCENE_MAX_MS], [50, 3000]),
  motion: time([MOTION_MIN_MS, MOTION_MAX_MS], [MOTION_MIN_MS, 3000]),
  latency: time([0, LATENCY_MAX_MS], [0, 1000], 10),
  limit: time([1, LATENCY_MAX_MS], [10, 2000], 10),
  pace: time([0, Infinity], [100, 3000]),
  stop: time([0, Infinity], [0, 10_000], 100),
  back: time([0, Infinity], [0, 10_000], 100),
  at: { unit: '%', limits: [0, 100], easy: [0, 100], step: 5, isWhole: false },
  scale: part([0, SCALE_MAX], [0.5, 2], 0.05),
  scaleX: SIDE,
  scaleY: SIDE,
  rotate: part([-TURN_MAX, TURN_MAX], [-45, 45], 1),
  turn: part([-ROTATE_LIMIT, ROTATE_LIMIT], [-45, 45], 1),
  x: SHIFT,
  y: SHIFT,
  opacity: SHARE,
  weight: part([WEIGHT_MIN, WEIGHT_MAX], [WEIGHT_MIN, 8], 0.5),
  count: REPEAT,
  times: REPEAT,
  size: part([PACKET_SIZE_MIN, PACKET_SIZE_MAX], [10, 50], 1),
  burst: whole([BURST_MIN, BURST_MAX], [BURST_MIN, BURST_MAX]),
  zoom: part([CAMERA_ZOOM_MIN, CAMERA_ZOOM_MAX], [CAMERA_ZOOM_MIN, CAMERA_ZOOM_MAX], 0.1),
  radius: part([0, RADIUS_MAX], [0, 32], 1),
  shadowX: SHADOW_SHIFT,
  shadowY: SHADOW_SHIFT,
  shadowBlur: part([0, SHADOW_BLUR_MAX], [0, 48], 1),
  shadowOpacity: SHARE,
  headSize: part([HEAD_SIZE_MIN, HEAD_SIZE_MAX], [HEAD_SIZE_MIN, 3], 0.1),
  fillAngle: part([0, GRADIENT_ANGLE_MAX], [0, GRADIENT_ANGLE_MAX], 5),
  fontSize: part([FONT_SIZE_MIN, FONT_SIZE_MAX], [FONT_SIZE_MIN, 32], 1),
};

/** The packets of a connection have other limits than those of a `send`. */
export const CARRY_LIMITS: Limits = [CARRY_EVERY_MIN_MS, CARRY_EVERY_MAX_MS];
export const PLAY_LIMITS: Limits = [MOTION_MIN_MS, MOTION_MAX_MS];
export const SEND_LIMITS: Limits = [1, SCENE_MAX_MS];
