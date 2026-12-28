import type { Point } from 'oak-format/engine/model/model.js';

export interface TouchHost {
  /** Abandons the one-finger press (a drag in progress goes back) because a pinch or a long press took over. */
  cancelPress: () => void;
  zoomAt: (factor: number, cx: number, cy: number) => void;
  panBy: (dx: number, dy: number) => void;
  longPress: (target: EventTarget | null, x: number, y: number) => void;
}

export interface TouchLike {
  pointerId: number;
  pointerType: string;
  clientX: number;
  clientY: number;
  target: EventTarget | null;
  timeStamp: number;
}

const LONG_PRESS_MS = 500;
/** A second press this soon is a double one. */
export const DOUBLE_TAP_MS = 320;
const DOUBLE_TAP_PX = 24;
/** A finger that moves this much or less is still. */
const STILL_PX = 10;

/** What the fingers on the screen do: the press of one finger, a pinch of two, or nothing until all are up. */
type Phase = 'press' | 'pinch' | 'spent';

const pointOf = (e: TouchLike): Point => ({ x: e.clientX, y: e.clientY });
const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

export class TouchGestures {
  private readonly fingers = new Map<number, Point>();
  private phase: Phase = 'press';
  /** The single finger that can still become a long press. */
  private holding: { from: Point; timer: ReturnType<typeof setTimeout> } | undefined;
  private lastTap: { at: Point; time: number } | undefined;

  constructor(private readonly host: TouchHost) {}

  /** True when the controller must ignore this pointerdown. */
  down(e: TouchLike): boolean {
    if (e.pointerType !== 'touch') return false;
    const at = pointOf(e);
    this.fingers.set(e.pointerId, at);
    if (this.phase === 'press') {
      if (this.fingers.size === 1) {
        this.hold(e.target, at);
        return false;
      }
      this.release();
      this.phase = 'pinch';
      this.host.cancelPress();
    }
    return true;
  }

  /** True when the controller must ignore this pointermove. */
  move(e: TouchLike): boolean {
    if (e.pointerType !== 'touch' || !this.fingers.has(e.pointerId)) return false;
    const at = pointOf(e);
    if (this.phase === 'pinch') this.pinch(e.pointerId, at);
    else {
      this.fingers.set(e.pointerId, at);
      if (this.holding && distance(this.holding.from, at) > STILL_PX) this.release();
    }
    return this.phase !== 'press';
  }

  /** True when the controller must ignore this pointerup or pointercancel. */
  up(e: TouchLike): boolean {
    if (e.pointerType !== 'touch' || !this.fingers.delete(e.pointerId)) return false;
    this.release();
    const swallowed = this.phase !== 'press';
    if (this.fingers.size === 0) this.phase = 'press';
    else if (this.fingers.size === 1 && this.phase === 'pinch') this.phase = 'spent';
    return swallowed;
  }

  /** A tap ended: true when it completes a double tap. */
  tap(e: TouchLike): boolean {
    if (e.pointerType !== 'touch') return false;
    const at = pointOf(e);
    const last = this.lastTap;
    const double = last !== undefined && e.timeStamp - last.time <= DOUBLE_TAP_MS && distance(last.at, at) <= DOUBLE_TAP_PX;
    this.lastTap = double ? undefined : { at, time: e.timeStamp };
    return double;
  }

  dispose(): void {
    this.release();
  }

  private hold(target: EventTarget | null, from: Point): void {
    const timer = setTimeout(() => {
      this.holding = undefined;
      this.phase = 'spent';
      this.host.cancelPress();
      this.host.longPress(target, from.x, from.y);
    }, LONG_PRESS_MS);
    this.holding = { from, timer };
  }

  private release(): void {
    clearTimeout(this.holding?.timer);
    this.holding = undefined;
  }

  /** Zooms and pans by what the move of one finger changes between the first two. */
  private pinch(id: number, at: Point): void {
    const before = this.span();
    this.fingers.set(id, at);
    const after = this.span();
    if (!before || !after) return;
    const factor = before.length > 0 && after.length > 0 ? after.length / before.length : 1;
    this.host.zoomAt(factor, after.middle.x, after.middle.y);
    this.host.panBy(after.middle.x - before.middle.x, after.middle.y - before.middle.y);
  }

  private span(): { length: number; middle: Point } | undefined {
    const [a, b] = this.fingers.values();
    return a && b && { length: distance(a, b), middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  }
}
