import { shallow } from 'zustand/shallow';
import { isPanButton, isRightButton, SpaceBar } from './pan-input';
import { codecFor } from '../../spec/codec';
import { commentsOf } from 'oak-format/engine/model/comments.js';
import type { Box, Point } from 'oak-format/engine/model/model.js';
import { useCanvas } from '../../store/canvas';
import { useComments } from '../../store/comments';
import { currentDoc, currentView, diagramLocked, useDoc } from '../../store/doc';
import { useGestures } from '../../store/gestures';
import { currentPlace, usePresence, peersHere } from '../../store/presence';
import { usePreview } from '../../store/preview';
import { useSelection } from '../../store/selection';
import { useTools } from '../../store/tools';
import { useUi, currentInsets, layoutOf } from '../../store/ui';
import { pruneSelection } from './actions';
import { FRAME_CSS, markDense } from './css';
import { OWN_MOTION_CSS, paintOwnMotion } from './own-motion';
import { paintDots } from './dot-grid';
import { diagramToScreen } from './coords';
import { echoDone, echoing } from './echo';
import { closestIn, idOf, readBoxes, toSvgPoint, visualSvg, type PointerAt } from './dom';
import { traitsOf } from './kinds';
import { moveDoubleClick } from './move-handle';
import { turnDoubleClick } from './rotate-handle';
import { finishGesture, moveGesture, paintSelection, partClick, partDoubleClick, planFor, restoreGesture, startGesture, type Gesture, type Plan } from './gestures';
import { drawnFrom, placeEdges, placeOf } from './drawn-edges';
import { clearLayer, drawHandles, rescaleOverlay } from './overlay';
import { hasResizeGrip, joinAt, shapeEl } from './shape-dom';
import { paletteDragOver, paletteDrop } from './palette-drop';
import { drawPins } from './pins';
import { onCursors } from '../../store/cursors';
import { reportView, VIEW_EVERY_MS } from '../../sync/cursor-port';
import { PresencePainter } from './presence-layer';
import { pickShape } from './shape-actions';
import { overlayClick, overlayDoubleClick } from './shape-gestures';
import { keepOrigin, keepScale, originOnScreen, type ScreenOrigin } from './origin';
import { setActiveCanvas, type CanvasHandle } from './registry';
import { isPageInUse, onlyDockMoved, PanZoom, type Room } from './view';
import { useAnimationPanel, usePlayer } from './player/store';
import { bindClipboard } from './clipboard';
import { aligning, realignTracked } from './align-next';
import { boxesFromSvg } from 'oak-format/engine/render/boxes.js';
import { elementDoubleClick, relayoutLabelEditor } from './label-edit';
import { relayoutShapeText } from './shape-text';
import { relayoutOrderBar, setPressing } from './order-bar';
import { noteInputFrom, openNextMenu, relayoutNextMenu, useNextMenu } from './next-menu';
import { drawLocks } from './locks';
import { quickAddFrom } from './node-actions';
import { onEdgeHandle } from './route-handles';
import { plusAt } from './plus-handles';
import { TouchGestures } from './touch';
import { isAutoLayout, layoutSig, ViewFollow, type LayoutSig } from './view-follow';
import { morphPage, morphSheet, snapshotSheet } from './morph';
import { PageFrameHold, setFrame } from './page-frame';
import { useTimeline } from './player/timeline-store';
import { sayDoublePress, sayPiecePress } from './piece-press';
import { applyFocusFor, carryFocus, syncMotionClass } from './focus-motion';
import { announceCanvasPress } from '../ui/usePopover';
import { closeContextMenu, inSelection, openContextMenu } from './context-menu';
import { paintVersionDiff } from './version-diff';
import { GesturePainter, type PeerGesture } from './gesture-layer';
import { frameOnce } from './frame-once';
import { GestureRecorder } from './gesture-record';
import { GestureSession } from './gesture-session';
import type { GestureFrame } from '../../../../src/gesture.ts';
import { publishGesture } from '../../sync/gesture-port';
import { canvasTexts } from '../../../../src/i18n/canvas.ts';

const DRAG_THRESHOLD = 4;
const TOUCH_THRESHOLD = 10;
const FIT_MARGIN = 16;
const WHEEL_ZOOM = 0.002;
const LINE_PX = 16;
/** Renders skipped in a row while a new node lands on its spot; the next one is drawn whatever it shows. */
const MAX_HOLDS = 2;

interface Press {
  x: number;
  y: number;
  x0: number;
  y0: number;
  pointer: number;
  moved: boolean;
  done: boolean;
  /** Started with a button that only moves the view. */
  pan: boolean;
  right: boolean;
  /** The box under it, for a press that is said to who waits for one; one with a key or a tool, or that stops what plays, is not. */
  on: { box: string | undefined } | undefined;
  plan: Plan | undefined;
  gesture: Gesture | undefined;
}

type Slot = 0 | 1;

/** A drawing that arrives, and the text it was made from; none: that of now. */
interface Sheet {
  html: string;
  file: string | undefined;
  source: string | undefined;
  /** It is of another text, in the place of the diagram. */
  isInstead: boolean;
}

const boxUnder = (target: EventTarget | null): string | undefined => {
  const box = closestIn(target, 'g.oak-node');
  return box ? idOf(box) : undefined;
};

/** The sheet of a page. All that goes before it, such as its styles, is not read: only the sheet is changed. */
function sheetIn(html: string): Element | null {
  const start = html.indexOf('<div class="oak-sheet', Math.max(0, html.indexOf('</head>')));
  return new DOMParser().parseFromString(start < 0 ? html : `<!DOCTYPE html>${html.slice(start)}`, 'text/html').querySelector('.oak-sheet');
}

const movesSome = (frame: GestureFrame): boolean => frame.sets.some((set) => set.attr === 'transform');

/** A new page of a pages document loads (and fits) like a new file. */
const viewKey = (file: string | undefined, page: string): string | undefined => (file === undefined ? undefined : `${file}#${page}`);

/**
 * Owns the preview iframes and every imperative canvas behaviour: no-flash sheet swaps, pan/zoom,
 * selection overlay, drag/connect gestures and palette drops. React only mounts and disposes it.
 */
export class CanvasController implements CanvasHandle {
  private readonly frames: [HTMLIFrameElement, HTMLIFrameElement];
  private front: Slot = 0;
  private file: string | undefined;
  private loading = false;
  private deferred: Sheet | undefined;
  private press: Press | undefined;
  private hoverId: string | undefined;
  private readonly view: PanZoom;
  private readonly pageHold: PageFrameHold;
  private readonly presence: PresencePainter;
  /** This tab's gesture, sent live to the others, and theirs, drawn here. */
  private readonly recorder: GestureRecorder;
  private readonly previews: GesturePainter;
  private readonly session: GestureSession;
  private readonly followView: ViewFollow;
  private readonly touch: TouchGestures;
  private readonly space = new SpaceBar(() => this.markPan());
  /** The right button's menu: where it was asked for before the button came up (macOS, Linux), or not wanted after a pan (Windows). */
  private menuAsked: MouseEvent | undefined;
  private menuSpent = false;
  private pointerAt: Point | undefined;
  private layout: LayoutSig | undefined;
  private held = 0;
  private room: Room | undefined;
  private viewTimer: ReturnType<typeof setTimeout> | undefined;
  /** Who moves things now (their selection outline hides meanwhile). */
  private moving = '';
  /** Frames arrive faster than the screen draws: the last one of each display frame is the only one applied. */
  private readonly paintGesturesOnce = frameOnce(() => this.paintGestures());
  /** After a panel opens or closes: a frame later the canvas has its new size too. */
  private readonly fitOnce = frameOnce(() => {
    if (!this.view.touched) this.view.glide(() => this.view.fit());
  });
  private isLive = false;
  private readonly paintedOnce = frameOnce(() => this.painted(this.view.k));
  private readonly cleanups: (() => void)[] = [];

  constructor(private readonly stage: HTMLElement) {
    this.frames = [this.makeFrame(true), this.makeFrame(false)];
    this.view = new PanZoom(
      () => this.doc(),
      () => ({ w: stage.clientWidth, h: stage.clientHeight }),
      (k) => this.painted(k),
      currentInsets,
    );
    this.pageHold = new PageFrameHold(
      () => this.svg(),
      (svg, frame) => this.reframe(svg, frame),
    );

    this.presence = new PresencePainter(
      { svg: () => visualSvg(this.doc()), size: () => ({ w: stage.clientWidth, h: stage.clientHeight }) },
      usePresence.getState().agentEdits,
    );

    this.recorder = new GestureRecorder((el, attr) => this.previews.original(el, attr));
    this.previews = new GesturePainter({
      gestures: () => this.gesturesHere(),
      svg: () => visualSvg(this.doc()),
      isLocal: (el) => this.recorder.touches(el),
      mute: (write) => this.recorder.mute(write),
    });
    this.session = new GestureSession({
      svg: () => this.svg(),
      page: () => currentPlace().page,
      canEdit: () => !diagramLocked(useDoc.getState()),
      nextOpen: () => useNextMenu.getState().menu !== undefined,
      docText: () => useDoc.getState().text,
      send: publishGesture,
      recorder: this.recorder,
    });

    this.followView = new ViewFollow({ fit: () => this.view.reset(), reveal: (b) => this.reveal(b), visible: (b) => this.visible(b) });
    this.touch = new TouchGestures({
      cancelPress: () => this.abandonPress(),
      zoomAt: (f, x, y) => this.changeLive(() => this.view.zoomAt(f, x, y)),
      panBy: (x, y) => this.changeLive(() => this.view.panBy(x, y)),
      longPress: (target, x, y) => this.longPress(target, x, y),
    });
    this.layout = layoutSig(currentDoc());

    const resize = new ResizeObserver(() => {
      const before = this.room;
      this.room = { width: stage.clientWidth, windowHeight: window.innerHeight, animating: useAnimationPanel.getState().open };
      if (this.view.touched || (isPageInUse() && onlyDockMoved(before, this.room))) this.reportView();
      else this.view.fit();
    });
    resize.observe(stage);

    this.cleanups.push(
      () => resize.disconnect(),
      usePreview.subscribe((s, prev) => {
        if (s.revision !== prev.revision && s.html !== undefined) this.show({ html: s.html, file: viewKey(s.file, s.page), source: s.source, isInstead: s.isInstead });
      }),
      useSelection.subscribe((s, prev) => {
        const svg = this.svg();
        if (!svg || s.selection === prev.selection) return;
        clearLayer(svg, 'handles');
        paintSelection(svg, s.selection);
        applyFocusFor(svg, s.selection);
      }),
      useAnimationPanel.subscribe((s, prev) => {
        const svg = this.svg();
        if (svg && s.open !== prev.open) paintSelection(svg, useSelection.getState().selection);
      }),
      useNextMenu.subscribe((s, prev) => {
        const svg = this.svg();
        if (svg && (s.menu?.serial !== prev.menu?.serial || s.menu?.ghost !== prev.menu?.ghost)) paintSelection(svg, useSelection.getState().selection);
        if (s.menu !== prev.menu) this.session.changed();
      }),
      useGestures.subscribe((s, prev) => {
        if (s.remote !== prev.remote) this.paintGesturesOnce.request();
        if (s.draft !== prev.draft) this.session.changed();
      }),
      useUi.subscribe((s, prev) => {
        const doc = this.doc();
        if (doc && s.motion !== prev.motion) syncMotionClass(doc, s.motion);
        if (doc && s.pageView !== prev.pageView) this.changeView(doc);
        if (!shallow(layoutOf(s).insets, layoutOf(prev).insets)) this.fitOnce.request();
      }),
      useCanvas.subscribe((s, prev) => {
        // They are for the drawing that plays, which is over this one.
        if (usePlayer.getState().zoom !== undefined) return;
        if (s.fitTick !== prev.fitTick) this.view.reset();
        if (s.zoomBy.tick !== prev.zoomBy.tick) this.view.glide(() => this.view.zoomCentre(s.zoomBy.factor));
      }),
      useDoc.subscribe((s, prev) => {
        if (s.text === prev.text) return;
        const svg = this.svg();
        if (svg) placeEdges(svg);
        pruneSelection();
        const layout = layoutSig(currentDoc());
        if (s.file === prev.file && s.page === prev.page && isAutoLayout(this.layout, layout)) this.followView.requestFit();
        this.layout = layout;
      }),
      useComments.subscribe((s, prev) => {
        if (s.unresolvedOnly !== prev.unresolvedOnly || s.focus !== prev.focus) this.pins();
      }),
      useTools.subscribe((s, prev) => {
        if (s.tool !== prev.tool) this.doc()?.body.classList.toggle('oak-tool', s.tool !== 'select');
      }),
      usePresence.subscribe((s, prev) => {
        if (s.peers !== prev.peers || s.agentEdits !== prev.agentEdits) this.paintPresence();
        if (s.peers !== prev.peers) this.paintGesturesOnce.request();
      }),
      onCursors(() => this.presence.move()),
      () => this.presence.dispose(),
      () => clearTimeout(this.viewTimer),
      () => this.session.dispose(),
      () => this.paintGesturesOnce.cancel(),
      () => this.fitOnce.cancel(),
      () => this.paintedOnce.cancel(),
      () => this.touch.dispose(),
      bindClipboard(stage.ownerDocument),
    );
    const win = stage.ownerDocument.defaultView;
    if (win) this.cleanups.push(this.space.press(win, () => !!this.svg()));

    const { html, file, page, source, isInstead } = usePreview.getState();
    if (html !== undefined) this.show({ html, file: viewKey(file, page), source, isInstead });
    setActiveCanvas(this);
  }

  dispose(): void {
    for (const fn of this.cleanups) fn();
    for (const f of this.frames) f.remove();
    setActiveCanvas(undefined);
  }

  /** Only drawings the visual editor can change: .json or .oak files (a page from another file is read-only here). */
  svg(): SVGSVGElement | undefined {
    return codecFor(useDoc.getState().file).editable && currentView()?.kind !== 'file' ? visualSvg(this.doc()) : undefined;
  }

  panBy(dx: number, dy: number): void {
    this.view.panBy(dx, dy);
  }

  focus(): void {
    const frame = this.frames[this.front];
    frame.focus({ preventScroll: true });
    frame.contentWindow?.focus();
  }

  /** Pans (and zooms out when needed) so the box, in file coordinates, sits in the middle of the stage. */
  reveal(box: Box): void {
    this.centreOn(box, (fit) => Math.min(1, fit));
  }

  /** Pans and zooms (in or out, never above 100%) so the box fills the stage with a margin. */
  fitBox(box: Box): void {
    this.centreOn(box, (fit) => Math.min(fit, 1 / this.view.k));
  }

  /** Zooms by `factor(fit)` around the box centre (fit: the factor that makes it fill the stage), then centres it. */
  private centreOn(box: Box, factor: (fit: number) => number): void {
    this.view.glide(() => this.centreNow(box, factor));
  }

  private centreNow(box: Box, factor: (fit: number) => number): void {
    const svg = this.svg();
    const m = svg?.getScreenCTM();
    if (!svg || !m) return;
    const k = Math.hypot(m.a, m.b);
    const { x, y, w: W, h: H } = this.view.room();
    const fit = Math.min((W - 2 * FIT_MARGIN) / Math.max(1, box.w * k), (H - 2 * FIT_MARGIN) / Math.max(1, box.h * k));
    const centre = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
    const at = diagramToScreen(m, centre);
    const f = factor(Math.max(0, fit));
    if (f > 0 && f !== 1) this.view.zoomAt(f, at.x, at.y);
    const after = svg.getScreenCTM();
    if (!after) return;
    const now = diagramToScreen(after, centre);
    this.view.panBy(x + W / 2 - now.x, y + H / 2 - now.y);
  }

  pointer(): Point | undefined {
    return this.pointerAt;
  }

  /** Grows the visible page around the "what comes next" ghost, or restores it when the ghost is gone. */
  holdPage(ghost: Box | undefined, keep = false): void {
    this.pageHold.hold(ghost, keep);
  }

  follow(ids: string[], then?: (svg: SVGSVGElement) => void): void {
    this.followView.follow(ids, then);
  }

  fitAfterRender(): void {
    this.followView.requestFit();
  }

  /** The whole box (file coordinates) is inside the stage, clear of the bars that float over its edges. */
  private visible(box: Box): boolean {
    const m = this.svg()?.getScreenCTM();
    if (!m) return true;
    const a = diagramToScreen(m, box);
    const b = diagramToScreen(m, { x: box.x + box.w, y: box.y + box.h });
    const { x, y, w, h } = this.view.room();
    return a.x >= x + FIT_MARGIN && a.y >= y + FIT_MARGIN && b.x <= x + w - FIT_MARGIN && b.y <= y + h - FIT_MARGIN;
  }

  /** A peer moving things shows its selection moving in the gesture layer, not at its old place. */
  private paintPresence(): void {
    const { peers, agentEdits } = usePresence.getState();
    const { remote } = useGestures.getState();
    this.presence.paint(
      peersHere(peers).map((p) => {
        const g = remote[p.clientId];
        return g && movesSome(g.frame) ? { ...p, selection: [] } : p;
      }),
      agentEdits,
    );
  }

  /** The gestures of the people on this file and page, with their names and colors; a peer's selection hides while it moves. */
  private gesturesHere(): PeerGesture[] {
    const { remote } = useGestures.getState();
    const { peers } = usePresence.getState();
    const place = currentPlace();
    const here: PeerGesture[] = [];
    for (const g of Object.values(remote)) {
      const peer = peers[g.clientId];
      if (peer && g.file === place.file && g.frame.page === place.page) here.push({ clientId: g.clientId, name: peer.name, color: peer.color, frame: g.frame });
    }
    return here;
  }

  private paintGestures(): void {
    this.previews.draw();
    const here = this.gesturesHere();
    const moving = here.filter((g) => movesSome(g.frame)).map((g) => g.clientId).join(' ');
    if (moving === this.moving) return;
    this.moving = moving;
    this.paintPresence();
  }

  /** The local gesture is over (its change, if any, is written): the others get its last frame, their previews come back. */
  private endGesture(): void {
    this.session.end();
    this.previews.draw();
  }

  /** This tab's pointer, in diagram units, for the other tabs (null off the drawing). */
  private reportPointer(e: PointerEvent): void {
    const svg = visualSvg(this.doc());
    this.pointerAt = svg ? toSvgPoint(svg, e.clientX, e.clientY) : undefined;
    usePresence.getState().setCursor(this.pointerAt ?? null);
  }

  private pins(): void {
    const svg = this.svg();
    const doc = currentDoc();
    if (!svg) return;
    const { unresolvedOnly, focus } = useComments.getState();
    drawPins(svg, doc ? commentsOf(doc) : [], { unresolvedOnly, focus });
  }

  centerPoint(): Point | undefined {
    const svg = this.svg();
    const { x, y, w, h } = this.view.room();
    return svg ? toSvgPoint(svg, x + w / 2, y + h / 2) : undefined;
  }

  cancelGesture(): boolean {
    const press = this.press;
    const svg = this.svg();
    if (!press?.gesture || press.done || !svg) return false;
    press.done = true;
    restoreGesture(svg, press.gesture);
    this.endGesture();
    this.flushDeferred();
    return true;
  }

  private doc(): Document | undefined {
    return this.frames[this.front].contentDocument ?? undefined;
  }

  private makeFrame(front: boolean): HTMLIFrameElement {
    const f = this.stage.ownerDocument.createElement('iframe');
    f.title = canvasTexts().panel.preview;
    f.className = `absolute inset-0 size-full border-0 bg-transparent [color-scheme:normal] ${front ? '' : 'invisible'}`;
    if (!front) f.setAttribute('aria-hidden', 'true');
    this.stage.appendChild(f);
    return f;
  }

  private show(sheet: Sheet): void {
    if (this.press?.gesture && !this.press.done) {
      this.deferred = sheet;
      return;
    }
    const { html, file } = sheet;
    if (file === this.file && !this.loading && this.holds(html)) return;
    if (file !== this.file || this.loading || !this.swap(sheet)) this.load(sheet);
    else this.rendered();
  }

  /** A render that shows a node made by a "+" off its spot is not drawn: the node moves first, then appears once, in place. */
  private holds(html: string): boolean {
    const current = usePreview.getState().source === useDoc.getState().text;
    if (current) echoDone();
    else if (echoing()) return true;
    const hold = aligning() && this.held < MAX_HOLDS && realignTracked(boxesFromSvg(html).nodes, current);
    this.held = hold ? this.held + 1 : 0;
    if (hold) usePreview.getState().request(true);
    return hold;
  }

  private flushDeferred(): void {
    const next = this.deferred;
    this.deferred = undefined;
    if (next) this.show(next);
  }

  /** Replaces only the .oak-sheet of the visible document, so pan/zoom and scripts stay untouched. */
  private swap({ html, source, isInstead }: Sheet): boolean {
    const doc = this.doc();
    const old = doc?.querySelector('.oak-sheet');
    if (!doc || !old) return false;
    const sheet = sheetIn(html);
    if (!sheet) return false;
    const before = originOnScreen(doc);
    const oldSvg = visualSvg(doc);
    const shown = snapshotSheet(oldSvg);
    const fresh = doc.importNode(sheet, true);
    const freshSvg = visualSvg(fresh);
    if (freshSvg) drawnFrom(freshSvg, source, isInstead);
    carryFocus(oldSvg, freshSvg, useSelection.getState().selection);
    old.replaceWith(fresh);
    const nextSvg = visualSvg(doc);
    const settle = nextSvg ? this.pageHold.adopt(nextSvg) : undefined;
    if (before) this.holdOrigin(doc, before);
    morphSheet(shown, nextSvg);
    if (nextSvg && settle) this.pageHold.settle(nextSvg, settle);
    return true;
  }

  /** Changes only the visible sheet frame (on-screen page bounds), sliding the paper and overlay layout with it. */
  private reframe(svg: SVGSVGElement, frame: Box): void {
    const doc = svg.ownerDocument;
    const before = originOnScreen(doc);
    const shown = snapshotSheet(svg);
    setFrame(svg, frame);
    if (before) this.holdOrigin(doc, before);
    else this.view.paint(doc);
    morphPage(shown, svg);
  }

  /** The drawing's bounds change after a move (the viewBox grows or shrinks): pan so file coordinates stay put on screen. */
  private holdOrigin(doc: Document, before: ScreenOrigin): void {
    const scaled = originOnScreen(doc);
    if (!scaled) return;
    const factor = keepScale(before, scaled);
    if (factor !== 1) {
      this.view.k *= factor;
      this.view.paint(doc);
    }
    const now = originOnScreen(doc);
    if (!now) return;
    const pan = keepOrigin(before, now);
    this.view.x += pan.x;
    this.view.y += pan.y;
    this.view.paint(doc);
  }

  /** Full load into the hidden frame, then flip frames once it is ready (no blank flash). */
  private load({ html, file, source, isInstead }: Sheet): void {
    if (file !== this.file) {
      this.view.touched = false;
      this.pageHold.clear();
    }
    this.file = file;
    this.loading = true;
    const slot: Slot = this.front === 0 ? 1 : 0;
    const frame = this.frames[slot];
    frame.onload = () => {
      const doc = frame.contentDocument;
      if (!doc?.head) return;
      this.wire(doc);
      const svg = visualSvg(doc);
      if (svg) drawnFrom(svg, source, isInstead);
      this.flip(slot);
      this.loading = false;
      if (this.view.touched) this.view.paint(doc);
      else this.view.fit(doc);
      this.rendered();
      void doc.fonts.ready.then(() => {
        if (!this.view.touched && this.doc() === doc) this.view.fit(doc);
      });
    };
    frame.srcdoc = html;
  }

  private flip(slot: Slot): void {
    const old = this.frames[this.front];
    const next = this.frames[slot];
    old.classList.add('invisible');
    old.setAttribute('aria-hidden', 'true');
    next.classList.remove('invisible');
    next.removeAttribute('aria-hidden');
    this.front = slot;
    this.press = undefined;
  }

  private rendered(): void {
    const svg = this.svg();
    const page = this.doc();
    const drawing = visualSvg(page);
    page?.body.classList.toggle('oak-edit', !!svg && !diagramLocked(useDoc.getState()));
    if (page) markDense(page);
    if (drawing) paintOwnMotion(drawing);
    this.hoverId = undefined;
    const { nodes, groups } = readBoxes(svg);
    useCanvas.getState().setBoxes(nodes, groups);
    if (svg) {
      relayoutLabelEditor(svg);
      relayoutShapeText(svg);
      relayoutOrderBar(svg);
      paintSelection(svg, useSelection.getState().selection);
      applyFocusFor(svg, useSelection.getState().selection);
      drawLocks(svg, currentDoc());
      paintVersionDiff(svg);
    }
    this.pins();
    useGestures.getState().release(Date.now(), usePreview.getState().source);
    this.previews.draw();
    this.paintPresence();
    this.presence.rendered();
    this.followView.rendered(svg);
    this.reportView();
  }

  /** Shows or hides the sheet; the drawing itself stays where it is on screen. */
  private changeView(doc: Document): void {
    const before = originOnScreen(doc);
    this.markView(doc);
    if (!this.view.touched) this.view.fit(doc);
    else if (before) this.holdOrigin(doc, before);
  }

  private markView(doc: Document): void {
    doc.body.classList.toggle('oak-free', !useUi.getState().pageView);
  }

  private markPan(): void {
    for (const f of this.frames) f.contentDocument?.body?.classList.toggle('oak-pan', this.space.held);
  }

  /** The view changed. A wheel or two fingers do it many times between two display frames: the drawing goes along at once, and what is laid over it waits for the frame. */
  private painted(k: number): void {
    if (this.isLive) return this.paintedOnce.request();
    this.paintedOnce.cancel();
    const doc = this.doc();
    const svg = visualSvg(doc);
    paintDots(this.stage, doc && originOnScreen(doc));
    if (svg) {
      rescaleOverlay(svg);
      relayoutLabelEditor(svg);
      relayoutShapeText(svg);
      relayoutNextMenu(svg);
      relayoutOrderBar(svg);
      if (useCanvas.getState().zoom !== k) {
        paintSelection(svg, useSelection.getState().selection);
        // A box that is now too small has none.
        if (this.hoverId !== undefined) drawHandles(svg, this.hoverId);
      }
    }
    if (useCanvas.getState().zoom !== k) useCanvas.getState().setZoom(k);
    this.reportView();
  }

  private changeLive(change: () => void): void {
    this.isLive = true;
    try {
      change();
    } finally {
      this.isLive = false;
    }
  }

  /** What this tab shows of the drawing, once it settles: the server sends only the pointers that are there. */
  private reportView(): void {
    this.viewTimer ??= setTimeout(() => {
      this.viewTimer = undefined;
      if (this.loading) return;
      const svg = visualSvg(this.doc());
      const a = svg && toSvgPoint(svg, 0, 0);
      const b = svg && toSvgPoint(svg, this.stage.clientWidth, this.stage.clientHeight);
      if (a && b) reportView({ x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y });
    }, VIEW_EVERY_MS);
  }

  private wire(doc: Document): void {
    const style = doc.createElement('style');
    style.textContent = FRAME_CSS + OWN_MOTION_CSS;
    doc.head.appendChild(style);
    doc.body.classList.toggle('oak-tool', useTools.getState().tool !== 'select');
    this.markView(doc);
    this.markPan();
    if (doc.defaultView) this.space.listen(doc.defaultView);
    syncMotionClass(doc, useUi.getState().motion);

    doc.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
    doc.addEventListener('pointerdown', (e) => this.pointerDown(e));
    doc.addEventListener('mousedown', (e) => {
      if (e.button === 1) e.preventDefault();
    });
    doc.addEventListener('pointermove', (e) => this.pointerMove(e, doc));
    doc.addEventListener('pointerup', (e) => this.pointerEnd(e, doc, false));
    doc.addEventListener('pointercancel', (e) => this.pointerEnd(e, doc, true));
    doc.addEventListener('mouseout', (e) => {
      if (e.relatedTarget !== null) return;
      this.pointerAt = undefined;
      usePresence.getState().setCursor(null);
    });
    bindClipboard(doc);
    doc.addEventListener(
      'click',
      (e) => {
        if (this.press?.moved) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
      true,
    );
    const over = (e: DragEvent): void => {
      const svg = this.svg();
      if (!svg || !paletteDragOver(svg, e)) return;
      this.session.begin('drop');
      this.session.changed();
    };
    doc.addEventListener('dragenter', over);
    doc.addEventListener('dragover', over);
    doc.addEventListener('dragleave', (e) => {
      const svg = this.svg();
      if (!svg || e.relatedTarget !== null) return;
      clearLayer(svg, 'drop');
      this.session.end();
    });
    doc.addEventListener('drop', (e) => {
      const svg = this.svg();
      if (!svg) return;
      paletteDrop(svg, e);
      this.session.end();
    });
    doc.addEventListener('contextmenu', (e) => this.contextMenu(e));
    doc.addEventListener('dblclick', (e) => {
      if (this.doubleClick(e)) e.preventDefault();
    });
    doc.defaultView?.addEventListener('keydown', (e) => this.forwardKey(e), true);
  }

  /** Key events inside the iframe never reach the app window: re-dispatch them so global shortcuts keep working. */
  private forwardKey(e: KeyboardEvent): void {
    const copy = new KeyboardEvent('keydown', {
      key: e.key,
      code: e.code,
      ctrlKey: e.ctrlKey,
      metaKey: e.metaKey,
      shiftKey: e.shiftKey,
      altKey: e.altKey,
      repeat: e.repeat,
      bubbles: true,
      cancelable: true,
    });
    const handled = !this.stage.ownerDocument.dispatchEvent(copy);
    if (!handled) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  private wheel(e: WheelEvent): void {
    e.preventDefault();
    closeContextMenu();
    const unit = e.deltaMode === 1 ? LINE_PX : e.deltaMode === 2 ? this.stage.clientHeight : 1;
    this.changeLive(() => this.view.zoomAt(Math.exp(-e.deltaY * unit * WHEEL_ZOOM), e.clientX, e.clientY));
  }

  private doubleClick(e: PointerAt): boolean {
    sayDoublePress();
    const svg = this.svg();
    return !!svg && !diagramLocked(useDoc.getState()) && (turnDoubleClick(svg, e.target) || moveDoubleClick(svg, e.target) || overlayDoubleClick(svg, e) || partDoubleClick(svg, e) || elementDoubleClick(svg, e));
  }

  /** A pinch or long press took over the finger: a running drag goes back, and no click follows. */
  private abandonPress(): void {
    const press = this.press;
    if (!press || press.done) return;
    press.done = true;
    press.moved = true;
    setPressing(false);
    const svg = this.svg();
    if (press.gesture && svg) restoreGesture(svg, press.gesture);
    this.endGesture();
    this.doc()?.body.classList.remove('oak-drag');
    this.flushDeferred();
  }

  /** Long press: the menu a right click opens. */
  private longPress(target: EventTarget | null, x: number, y: number): void {
    target?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: x, clientY: y }));
  }

  /** Right click: selects what is under the pointer (a multiple selection that holds it stays), then opens the actions menu. */
  private contextMenu(e: MouseEvent): void {
    const svg = this.svg();
    if (!svg) return;
    e.preventDefault();
    if (this.press?.right && !this.press.done) {
      this.menuAsked = e;
      return;
    }
    if (this.menuSpent) {
      this.menuSpent = false;
      return;
    }
    if (useTools.getState().tool !== 'select') useTools.getState().setTool('select');
    const { selection: before } = useSelection.getState();
    if (!inSelection(e.target)) this.click({ target: e.target, clientX: e.clientX, clientY: e.clientY, shiftKey: false });
    openContextMenu(svg, e, before);
  }

  private pointerDown(e: PointerEvent): void {
    noteInputFrom(e);
    const isPlain = useTimeline.getState().atMs === undefined && useTools.getState().tool === 'select' && !(e.shiftKey || e.ctrlKey || e.metaKey || e.altKey);
    announceCanvasPress(this.stage.ownerDocument.defaultView);
    this.menuAsked = undefined;
    this.menuSpent = false;
    const pan = isPanButton(e, this.space.held);
    if (this.touch.down(e) || (e.button !== 0 && !pan)) return;
    setPressing(true);
    const svg = this.svg();
    this.press = {
      x: e.clientX,
      y: e.clientY,
      x0: e.clientX,
      y0: e.clientY,
      pointer: e.pointerId,
      moved: false,
      done: false,
      pan,
      right: isRightButton(e),
      on: isPlain ? { box: boxUnder(e.target) } : undefined,
      plan: svg && !pan && !diagramLocked(useDoc.getState()) ? planFor(svg, e) : undefined,
      gesture: undefined,
    };
  }

  private pointerMove(e: PointerEvent, doc: Document): void {
    this.reportPointer(e);
    if (this.touch.move(e)) return;
    const press = this.press;
    if (!press || press.done) {
      this.hover(e);
      return;
    }
    const svg = this.svg();
    if (!press.moved) {
      if (Math.hypot(e.clientX - press.x0, e.clientY - press.y0) < (e.pointerType === 'touch' ? TOUCH_THRESHOLD : DRAG_THRESHOLD)) return;
      press.moved = true;
      this.capture(doc, press.pointer);
      this.hoverId = undefined;
      if (svg && press.plan) {
        this.previews.revert();
        press.gesture = startGesture(svg, press.plan);
        if (press.gesture) this.session.begin('drag', svg);
      }
      if (!press.gesture) doc.body.classList.add('oak-drag');
    }
    if (press.gesture) {
      if (svg) moveGesture(svg, press.gesture, e, this.pointerAt);
      this.session.changed();
      this.previews.draw();
      return;
    }
    this.view.panBy(e.clientX - press.x, e.clientY - press.y);
    press.x = e.clientX;
    press.y = e.clientY;
  }

  private pointerEnd(e: PointerEvent, doc: Document, cancel: boolean): void {
    setPressing(false);
    if (this.touch.up(e)) return;
    const press = this.press;
    if (!press || press.done) return;
    press.done = true;
    const svg = this.svg();
    if (press.gesture && svg) {
      if (cancel) restoreGesture(svg, press.gesture);
      else finishGesture(svg, press.gesture);
      this.endGesture();
    } else if (press.moved) doc.body.classList.remove('oak-drag');
    else if (!cancel && !press.pan) {
      const { selection: before } = useSelection.getState();
      this.click(e);
      const { selection: pressed } = useSelection.getState();
      if (press.on && press.on.box === boxUnder(e.target) && pressed !== before && pressed.kind !== 'none') sayPiecePress({ before, pressed });
      if (this.touch.tap(e)) this.doubleClick(e);
    }
    if (press.right && !cancel) {
      if (this.menuAsked) {
        if (!press.moved) this.contextMenu(this.menuAsked);
      } else this.menuSpent = press.moved;
      this.menuAsked = undefined;
    }
    setTimeout(() => {
      if (this.press === press) this.press = undefined;
    }, 0);
    this.flushDeferred();
  }

  /** Asks the page for the rest of the moves of this pointer. */
  private capture(doc: Document, pointer: number): void {
    try {
      doc.documentElement.setPointerCapture(pointer);
    } catch {
      // The pointer is already gone: the drag goes on with the events that still arrive.
    }
  }

  private hover(e: PointerEvent): void {
    const svg = this.svg();
    if (!svg || diagramLocked(useDoc.getState())) return;
    const handle = closestIn(e.target, '.hdl, .trn');
    if (handle) {
      if (!handle.classList.contains('trn') && !hasResizeGrip(svg, idOf(handle))) return;
      this.hoverId = undefined;
      drawHandles(svg, undefined);
      return;
    }
    const node = closestIn(e.target, 'g.oak-node');
    const id = node ? idOf(node) : joinAt(svg, e.target, toSvgPoint(svg, e.clientX, e.clientY));
    if (id === this.hoverId) return;
    this.hoverId = id;
    drawHandles(svg, id);
  }

  private click(e: PointerAt & { shiftKey: boolean }): void {
    const svg = this.svg();
    if (!svg || closestIn(e.target, '.rsz, .trn') || overlayClick(svg, e) || partClick(svg, e)) return;
    const plus = plusAt(e.target);
    if (plus) {
      if (e.shiftKey) quickAddFrom(plus.id, plus.side);
      else openNextMenu(plus.id, plus.side);
      return;
    }
    const s = useSelection.getState();
    if (onEdgeHandle(e.target)) return e.shiftKey && s.selection.kind === 'edge' ? s.toggleEdge(s.selection.index) : undefined;
    const index = placeOf(closestIn(e.target, 'g.oak-edge, g.oak-elabel'));
    if (index !== undefined) {
      return e.shiftKey && traitsOf(svg).hasLines ? s.toggleEdge(index) : s.select({ kind: 'edge', index });
    }
    const node = closestIn(e.target, 'g.oak-node, .hdl');
    if (node && shapeEl(svg, idOf(node))) return pickShape(idOf(node), e.shiftKey);
    if (node) return e.shiftKey ? s.toggleNode(idOf(node)) : s.select({ kind: 'node', ids: [idOf(node)] });
    const zone = closestIn(e.target, 'g.oak-zone');
    if (zone) return e.shiftKey ? s.toggleZone(idOf(zone)) : s.select({ kind: 'zone', id: idOf(zone) });
    const lane = closestIn(e.target, 'g.oak-lane');
    if (lane) return s.select({ kind: 'lane', id: idOf(lane) });
    if (!e.shiftKey) s.clear();
  }
}
