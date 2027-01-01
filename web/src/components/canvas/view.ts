import type { Insets } from '../../store/ui';
import { EASE_OUT, reducedMotion } from './morph';
import type { Size } from 'oak-format/engine/model/edit/placement.js';
import type { Box } from 'oak-format/engine/model/model.js';

const MIN_ZOOM = 0.1;
const GLIDE_MS = 360;
const MAX_ZOOM = 4;
/** Without a move for this long, the view rests and the drawing is painted sharp again. */
const HOLD_MS = 180;
export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

/** What the canvas had around it when its size was last read. */
export interface Room {
  width: number;
  windowHeight: number;
  /** The timeline or the bar that asks for pieces can be under it. */
  animating: boolean;
}

/** Only what is under the canvas while an animation is edited grew or shrank: the drawing stays where the pointer is about to press it. */
export const onlyDockMoved = (before: Room | undefined, now: Room): boolean =>
  before !== undefined && before.animating && now.animating && before.width === now.width && before.windowHeight === now.windowHeight;

/** After a reload that keeps the panel open, its timeline arrives before anyone touches the page: the drawing can still move. */
export const isPageInUse = (): boolean => navigator.userActivation?.hasBeenActive ?? true;

/** Pan/zoom applied as a CSS transform on the iframe body; `touched` stops auto-fit once the user moved the view. */
export class PanZoom {
  x = 0;
  y = 0;
  k = 1;
  touched = false;
  private gliding: Animation | undefined;
  private held: { body: HTMLElement; timer: ReturnType<typeof setTimeout> } | undefined;

  constructor(
    private readonly doc: () => Document | undefined,
    private readonly viewport: () => Size,
    private readonly onPaint: (k: number) => void,
    /** What floats over the edges of the viewport. */
    private readonly insets: () => Insets = () => NO_INSETS,
  ) {}

  /** The part of the viewport that nothing covers. */
  room(): Box {
    const { w, h } = this.viewport();
    const { top, right, bottom, left } = this.insets();
    return { x: left, y: top, w: Math.max(1, w - left - right), h: Math.max(1, h - top - bottom) };
  }

  paint(target = this.doc()): void {
    this.gliding?.cancel();
    this.gliding = undefined;
    if (target?.body) target.body.style.transform = `translate(${this.x}px,${this.y}px) scale(${this.k})`;
    this.onPaint(this.k);
  }

  /**
   * While the view moves, the browser moves the picture it already has: painting every shadow again for each frame of a
   * zoom takes longer than a frame.
   */
  hold(): void {
    const body = this.doc()?.body;
    if (!body) return;
    if (this.held?.body !== body) this.release();
    clearTimeout(this.held?.timer);
    body.style.willChange = 'transform';
    this.held = { body, timer: setTimeout(() => this.release(), HOLD_MS) };
  }

  release(): void {
    if (!this.held) return;
    clearTimeout(this.held.timer);
    this.held.body.style.willChange = '';
    this.held = undefined;
  }

  /** Fits both axes, never above 100%. */
  fit(target = this.doc()): void {
    if (!target?.body) return;
    const w = target.body.offsetWidth || 1;
    const h = target.body.offsetHeight || 1;
    const { x, y, w: W, h: H } = this.room();
    this.k = Math.max(MIN_ZOOM, Math.min(1, W / w, H / h));
    this.x = x + Math.max(0, (W - w * this.k) / 2);
    this.y = y + Math.max(0, (H - h * this.k) / 2);
    this.paint(target);
  }

  reset(): void {
    this.touched = false;
    this.glide(() => this.fit());
  }

  /**
   * Runs a view change that the user did not drive (fit, reveal, follow) as a short glide from where the view is now; what
   * floats over the drawing (rename field, menus) is laid out again on every frame of it, so it glides along.
   */
  glide(change: () => void): void {
    const body = this.doc()?.body;
    const from = body ? getComputedStyle(body).transform : 'none';
    change();
    if (!body || typeof body.animate !== 'function' || reducedMotion()) return;
    const to = body.style.transform;
    if (from === 'none' || !to) return;
    const run = body.animate([{ transform: from }, { transform: to }], { duration: GLIDE_MS, easing: EASE_OUT });
    this.gliding = run;
    const follow = (): void => {
      if (this.gliding !== run) return;
      this.onPaint(this.k);
      if (run.playState === 'running') requestAnimationFrame(follow);
    };
    requestAnimationFrame(follow);
    run.onfinish = () => {
      if (this.gliding !== run) return;
      this.gliding = undefined;
      this.onPaint(this.k);
    };
  }

  zoomAt(factor: number, cx: number, cy: number): void {
    this.touched = true;
    const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.k * factor));
    const r = k / this.k;
    this.x = cx - (cx - this.x) * r;
    this.y = cy - (cy - this.y) * r;
    this.k = k;
    this.paint();
  }

  zoomCentre(factor: number): void {
    const { x, y, w, h } = this.room();
    this.zoomAt(factor, x + w / 2, y + h / 2);
  }

  panBy(dx: number, dy: number): void {
    this.touched = true;
    this.x += dx;
    this.y += dy;
    this.paint();
  }
}
