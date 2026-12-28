import { AGENT_GESTURE_MS, framesFor } from '../gesture-agent.js';
import type { GestureFrame } from '../gesture.js';
import { isObject } from '../model/index.js';
import type { Box } from 'oak-format/engine/render/boxes.js';
import type { BoxesProvider } from './boxes.js';

export interface AgentCursor {
  x: number;
  y: number;
}

export interface AgentPreview {
  /** Centre of the first touched box after the edit. */
  cursor: AgentCursor | null;
  frames: GestureFrame[];
}

const NONE: AgentPreview = { cursor: null, frames: [] };

const centre = (box: Box): AgentCursor => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 });

/** Where the agent's cursor goes and the drag preview of what it moved, from the boxes before and after its edit. Best effort: a document that cannot be drawn gives none. */
export async function agentPreview(before: unknown, after: unknown, page: string | undefined, touched: readonly string[], boxes: BoxesProvider): Promise<AgentPreview> {
  if (touched.length === 0 || !isObject(before) || !isObject(after)) return NONE;
  try {
    const [was, now] = [await boxes(before, page), await boxes(after, page)];
    const first = touched.map((id) => now[id]).find((box) => box !== undefined);
    return { cursor: first ? centre(first) : null, frames: framesFor(was, now, touched, { page: page ?? null }) };
  } catch {
    return NONE;
  }
}

/** Sends the frames spread over `totalMs`; resolves right after the last one (the commit), so the write follows it. */
export async function playFrames(frames: readonly GestureFrame[], send: (frame: GestureFrame) => void, totalMs = AGENT_GESTURE_MS): Promise<void> {
  const gap = frames.length > 0 ? totalMs / frames.length : 0;
  for (const [i, frame] of frames.entries()) {
    send(frame);
    if (i < frames.length - 1) await new Promise((done) => setTimeout(done, gap));
  }
}
