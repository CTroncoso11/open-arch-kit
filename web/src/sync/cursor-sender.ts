import { pace, pointMessage, viewMessage, type CursorState } from '../../../src/cursors.ts';
import type { Box, Point } from 'oak-format/engine/model/model.js';

/** With few people a pointer goes out on every frame; with many the server would drop most of that. */
const MIN_EVERY_MS = 16;
const MAX_EVERY_MS = 60;
/** A pointer this long without moving has stopped: frames are uneven, so one round without news is not enough. */
const QUIET_MS = 40;

export interface CursorLink {
  /** Awareness client id of this tab. */
  client: number;
  send: (message: Uint8Array) => void;
  /** People connected, this tab included. */
  people: () => number;
}

/** Sends this tab's pointer, and the part of the drawing it shows, to the server. */
export class CursorSender {
  private at: (Point & { t: number }) | undefined;
  private sent: CursorState = 'gone';
  private sentT = 0;
  private fresh = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private view: Box | undefined;

  constructor(
    private readonly link: CursorLink,
    private readonly clock: () => number = () => performance.now(),
  ) {}

  move(point: Point | null): void {
    if (!point) {
      if (this.sent !== 'gone' && this.at) this.post('gone', this.clock());
      this.at = undefined;
      this.fresh = false;
      return this.stop();
    }
    this.at = { ...point, t: this.clock() };
    this.fresh = true;
    if (this.timer === undefined) this.tick();
  }

  look(view: Box): void {
    this.view = view;
    this.sendView();
  }

  /** The server forgot this tab (a new connection). */
  resume(): void {
    this.sendView();
    if (this.at) this.post('rest', this.clock());
  }

  stop(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  /** One sample per round while it moves; the round that finds it quiet says so, and is the last. */
  private tick(): void {
    this.timer = undefined;
    if (!this.at) return;
    const now = this.clock();
    if (this.fresh) this.post('move', this.at.t);
    else if (now - this.at.t >= QUIET_MS) return this.post('rest', now);
    this.fresh = false;
    this.timer = setTimeout(() => this.tick(), pace(this.link.people(), MIN_EVERY_MS, MAX_EVERY_MS));
  }

  private post(state: CursorState, t: number): void {
    if (!this.at) return;
    this.sent = state;
    this.sentT = Math.max(this.sentT + 1, Math.round(t));
    this.link.send(pointMessage({ client: this.link.client, state, t: this.sentT, x: this.at.x, y: this.at.y }));
  }

  private sendView(): void {
    if (this.view) this.link.send(viewMessage(this.view));
  }
}
