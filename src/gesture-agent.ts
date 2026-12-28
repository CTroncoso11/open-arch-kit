import type { Box } from 'oak-format/engine/render/boxes.js';
import type { GestureFrame, PatchSet } from './gesture.js';

export const AGENT_GESTURE_FRAMES = 6;
export const AGENT_GESTURE_MS = 300;

export interface FramesOptions {
  page?: string | null;
  /** `seq` of the first frame; later ones follow it. */
  seq?: number;
}

interface Shift {
  id: string;
  dx: number;
  dy: number;
}

const round = (n: number): number => Math.round(n * 100) / 100;

function shifts(before: Readonly<Record<string, Box>>, after: Readonly<Record<string, Box>>, touched: readonly string[]): Shift[] {
  return [...new Set(touched)].flatMap((id): Shift[] => {
    const from = before[id];
    const to = after[id];
    if (!from || !to) return [];
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    return dx !== 0 || dy !== 0 ? [{ id, dx, dy }] : [];
  });
}

/**
 * The drag preview of an agent move: one frame per step, each shifting the moved nodes a bit more, the last one
 * `commit` (the write follows it). Nothing moved, nothing to preview. Send them every AGENT_GESTURE_MS / frames.
 */
export function framesFor(
  before: Readonly<Record<string, Box>>,
  after: Readonly<Record<string, Box>>,
  touched: readonly string[],
  { page = null, seq = 1 }: FramesOptions = {},
): GestureFrame[] {
  const moved = shifts(before, after, touched);
  if (moved.length === 0) return [];
  return Array.from({ length: AGENT_GESTURE_FRAMES }, (_, i): GestureFrame => {
    const k = (i + 1) / AGENT_GESTURE_FRAMES;
    const sets = moved.map(({ id, dx, dy }): PatchSet => ({ attr: 'transform', value: `translate(${round(dx * k)} ${round(dy * k)})`, add: true, at: [['id', 'oak-node', id]] }));
    const last = i === AGENT_GESTURE_FRAMES - 1;
    return { seq: seq + i, page, kind: 'drag', sets, shapes: [], ...(last ? { end: 'commit' as const } : {}) };
  });
}
