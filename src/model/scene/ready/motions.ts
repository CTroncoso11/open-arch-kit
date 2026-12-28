import { SEND_LEGS_MAX } from 'oak-format/engine/model/limits.js';
import type { ActionTarget, MotionDefinition, PlayAction, SendAction, SetAction, SetLook } from 'oak-format/engine/model/scene/data.js';

export type MotionSuit = 'box' | 'line' | 'both';

/** A `line` motion goes with the arrow that is drawn to a box: it plays on that box. */
export interface ReadyMotion {
  definition: MotionDefinition;
  suits: MotionSuit;
  format: 2 | 3;
  hidden?: true;
}

const DEFINITIONS = {
  rebote: {
    durationMs: 1000,
    frames: [{ at: 0, y: 0 }, { at: 25, y: -26, ease: 'out' }, { at: 50, y: 0, ease: 'in' }, { at: 67, y: -11, ease: 'out' }, { at: 84, y: 0, ease: 'in' }, { at: 92, y: -4, ease: 'out' }, { at: 100, y: 0, ease: 'in' }],
  },
  giro: {
    durationMs: 900,
    frames: [{ at: 0, rotate: 0 }, { at: 100, rotate: 360, ease: 'back' }],
  },
  parpadeo: {
    durationMs: 1000,
    frames: [{ at: 0, opacity: 1 }, { at: 20, opacity: 0.12 }, { at: 40, opacity: 1 }, { at: 60, opacity: 0.12 }, { at: 100, opacity: 1 }],
  },
  explosion: {
    durationMs: 900,
    burst: 14,
    frames: [{ at: 0, scale: 1 }, { at: 22, scale: 0.86, ease: 'out' }, { at: 45, scale: 1.16, ease: 'out' }, { at: 100, scale: 1 }],
  },
  cae: {
    durationMs: 1000,
    frames: [{ at: 0, y: -90, opacity: 0 }, { at: 48, y: 0, opacity: 1, ease: 'in' }, { at: 66, y: -14, ease: 'out' }, { at: 84, y: 0, ease: 'in' }, { at: 100, y: 0, opacity: 1 }],
  },
  conecta: {
    durationMs: 700,
    frames: [{ at: 0, scale: 1 }, { at: 40, scale: 1.12, ease: 'out' }, { at: 100, scale: 1 }],
  },
  gelatina: {
    durationMs: 1000,
    frames: [{ at: 0, scale: 1 }, { at: 20, scale: 1.18, ease: 'out' }, { at: 40, scale: 0.9 }, { at: 60, scale: 1.08 }, { at: 80, scale: 0.97 }, { at: 100, scale: 1 }],
  },
  golpe: {
    durationMs: 450,
    frames: [{ at: 0, scale: 1 }, { at: 25, scale: 0.86, ease: 'out' }, { at: 60, scale: 1.09, ease: 'out' }, { at: 100, scale: 1 }],
  },
  flota: {
    durationMs: 2600,
    frames: [{ at: 0, y: 0, rotate: 0 }, { at: 30, y: -10, rotate: -2 }, { at: 70, y: -8, rotate: 2 }, { at: 100, y: 0, rotate: 0 }],
  },
  brilla: {
    durationMs: 1100,
    frames: [{ at: 0, fill: '#ffffff', stroke: '#7a3b1c', weight: 1.25 }, { at: 45, fill: '#ffd9b0', stroke: '#ff883d', weight: 4, ease: 'out' }, { at: 100, fill: '#ffffff', stroke: '#7a3b1c', weight: 1.25 }],
  },
  saluda: {
    durationMs: 900,
    frames: [{ at: 0, rotate: 0 }, { at: 20, rotate: -11, ease: 'out' }, { at: 42, rotate: 9 }, { at: 62, rotate: -6 }, { at: 82, rotate: 4 }, { at: 100, rotate: 0 }],
  },
  voltea: {
    durationMs: 900,
    frames: [{ at: 0, scaleX: 1 }, { at: 50, scaleX: -1 }, { at: 100, scaleX: 1 }],
  },
  tiembla: {
    durationMs: 400,
    frames: [{ at: 0, x: 0 }, { at: 25, x: -6 }, { at: 50, x: 6 }, { at: 75, x: -4 }, { at: 100, x: 0 }],
  },
} satisfies Record<string, MotionDefinition>;

type MotionId = keyof typeof DEFINITIONS;

const META: Record<MotionId, { suits: MotionSuit; hidden?: true }> = {
  rebote: { suits: 'box' },
  giro: { suits: 'box' },
  parpadeo: { suits: 'both' },
  explosion: { suits: 'box' },
  cae: { suits: 'box' },
  conecta: { suits: 'line' },
  gelatina: { suits: 'box' },
  golpe: { suits: 'box' },
  flota: { suits: 'box' },
  brilla: { suits: 'box' },
  saluda: { suits: 'box' },
  voltea: { suits: 'box' },
  tiembla: { suits: 'box', hidden: true },
};

const needsFormat3 = ({ burst, frames }: MotionDefinition): boolean => burst !== undefined || frames.some((frame) => 'scaleX' in frame || 'scaleY' in frame);

const DEFINED = new Map<string, MotionDefinition>(Object.entries(DEFINITIONS));

export const READY_MOTIONS: Readonly<Record<string, ReadyMotion>> = Object.fromEntries(
  Object.entries(META).flatMap(([id, meta]) => {
    const definition = DEFINED.get(id);
    return definition ? [[id, { definition, format: needsFormat3(definition) ? 3 : 2, ...meta } satisfies ReadyMotion]] : [];
  }),
);

export const READY_LOOKS: Readonly<Record<'bien' | 'mal' | 'calor' | 'normal' | 'duda', SetLook>> = {
  bien: { fill: '#e6f4df', stroke: '#3e8a2c', weight: 3 },
  mal: { fill: '#fbe3e6', stroke: '#b23a48', weight: 3 },
  calor: { fill: '#ffe2c2', stroke: '#e06a10', weight: 3 },
  normal: { fill: '#ffffff', stroke: '#7a3b1c', weight: 1.25 },
  duda: { fill: '#fdf3cf', stroke: '#8a6d00', weight: 3 },
};

export const READY_ARROWS: Readonly<Record<'bien' | 'mal' | 'normal' | 'cortada' | 'prueba' | 'entera', SetLook>> = {
  bien: { color: '#3e8a2c', weight: 2.4 },
  mal: { color: '#b23a48', weight: 2.4 },
  normal: { color: '#c33c00', weight: 1.4 },
  cortada: { color: '#b23a48', weight: 2.4, line: 'dashed' },
  prueba: { color: '#8a6d00', weight: 2.4, line: 'dashed' },
  entera: { color: '#c33c00', weight: 1.4, line: 'solid' },
};

type SendMore = Partial<Omit<SendAction, 'do' | 'packet' | 'path'>>;

/** A way longer than one `send` takes goes in parts, each one after the one before. */
export function sendAction(packet: string, path: readonly string[], more: SendMore = {}): SendAction {
  const rest = path.slice(SEND_LEGS_MAX);
  const part = path.slice(0, SEND_LEGS_MAX + 1);
  const { then, delayMs, ...shared } = more;
  const after = rest.length > 1 ? [sendAction(packet, rest, { ...shared, ...(then ? { then } : {}) })] : then;
  return { do: 'send', packet, path: part, overMs: 800 * Math.max(0, part.length - 1), ...shared, ...(delayMs === undefined ? {} : { delayMs }), ...(after ? { then: after } : {}) };
}

export function playAction(motion: string, on: ActionTarget, more: Partial<Omit<PlayAction, 'do' | 'motion' | 'on'>> = {}): PlayAction {
  return { do: 'play', motion, on, ...more };
}

export function setAction(on: ActionTarget, look: SetLook, more: Partial<Omit<SetAction, 'do' | 'on' | 'look'>> = {}): SetAction {
  return { do: 'set', on, look: { ...look }, overMs: 300, ...more };
}
