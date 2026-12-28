import { fitGesture, GESTURE_FRAME_MS, GESTURE_HEARTBEAT_MS, type GestureFrame, type GestureKind } from '../../../../src/gesture.ts';
import { throttle, type Throttled } from '../../hooks/throttle';
import { useGestures } from '../../store/gestures';
import type { GestureRecorder } from './gesture-record';
import { overlayShapes } from './gesture-record';

type Content = Omit<GestureFrame, 'seq' | 'end'>;
type End = NonNullable<GestureFrame['end']>;
/** Gestures driven by the pointer (or a palette drag) that this tab starts and ends itself. */
export type PointerKind = Extract<GestureKind, 'drag' | 'drop'>;

export interface GestureSessionDeps {
  svg: () => SVGSVGElement | undefined;
  page: () => string | null;
  /** View-only people never send gestures: they cannot make the change. */
  canEdit: () => boolean;
  /** "What comes next" is open: its ghost goes out while it is. */
  nextOpen: () => boolean;
  /** The document text now: an end after which it differs is a commit. */
  docText: () => string;
  send: (frame: GestureFrame) => void;
  recorder: GestureRecorder;
}

/**
 * This tab's side of live gestures: while a pointer gesture, a palette drag, the "what comes next" ghost or inline
 * typing runs, it sends what the others need to draw it, at most every GESTURE_FRAME_MS and again every
 * GESTURE_HEARTBEAT_MS while nothing moves; then one last frame that says whether the document changed.
 */
export class GestureSession {
  private seq = Date.now();
  private live: PointerKind | undefined;
  private shown: Content | undefined;
  private last = '';
  private textAtStart = '';
  private beat: ReturnType<typeof setInterval> | undefined;
  private readonly tick: Throttled;

  constructor(private readonly deps: GestureSessionDeps) {
    this.tick = throttle(() => this.flush(false), GESTURE_FRAME_MS);
  }

  get running(): PointerKind | undefined {
    return this.live;
  }

  /** A pointer gesture (`svg`: its drawing, watched for the elements it changes) or a palette drag starts. */
  begin(kind: PointerKind, svg?: SVGSVGElement): void {
    if (this.live === kind) return;
    this.live = kind;
    if (kind === 'drag' && svg) this.deps.recorder.start(svg);
    this.changed();
  }

  /** Something the others see may have changed: a frame goes out soon, after the change that is running now. */
  changed(): void {
    queueMicrotask(this.tick);
  }

  /** The pointer gesture is over: the last frame goes out at once, a commit when the document changed since it began. */
  end(): void {
    if (this.live === undefined) return;
    this.tick.cancel();
    this.flush(false, this.closing());
    this.live = undefined;
    this.deps.recorder.stop();
    this.changed();
  }

  dispose(): void {
    this.tick.cancel();
    if (this.shown) this.emit({ ...this.shown, end: 'cancel' });
    this.shown = undefined;
    this.pulse(false);
    this.live = undefined;
    this.deps.recorder.stop();
  }

  private closing(): End {
    return this.deps.docText() === this.textAtStart ? 'cancel' : 'commit';
  }

  private content(): Content | undefined {
    const svg = this.deps.svg();
    if (!svg || !this.deps.canEdit()) return undefined;
    const draft = useGestures.getState().draft;
    const kind: GestureKind | undefined = this.live ?? (draft ? 'type' : this.deps.nextOpen() ? 'next' : undefined);
    if (!kind) return undefined;
    const content: Content = { page: this.deps.page(), kind, sets: this.live === 'drag' ? this.deps.recorder.sets() : [], shapes: overlayShapes(svg) };
    return draft ? { ...content, text: draft } : content;
  }

  private flush(force: boolean, end?: End): void {
    const content = this.content();
    if (content && end === undefined) {
      const key = JSON.stringify(content);
      if (key === this.last && !force) return;
      if (!this.shown) this.textAtStart = this.deps.docText();
      this.last = key;
      this.shown = content;
      this.emit(content);
      this.pulse(true);
      return;
    }
    const before = this.shown;
    if (!before) return;
    this.shown = undefined;
    this.last = '';
    this.pulse(false);
    this.emit({ ...(content ?? before), shapes: before.shapes, end: end ?? this.closing() });
  }

  private emit(content: Content & { end?: End }): void {
    this.seq += 1;
    this.deps.send(fitGesture({ ...content, seq: this.seq }));
  }

  private pulse(on: boolean): void {
    if (on && this.beat === undefined) this.beat = setInterval(() => this.flush(true), GESTURE_HEARTBEAT_MS);
    if (!on) {
      clearInterval(this.beat);
      this.beat = undefined;
    }
  }
}
