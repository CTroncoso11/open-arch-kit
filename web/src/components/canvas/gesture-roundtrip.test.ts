// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GESTURE_FRAME_MS, type GestureFrame } from '../../../../src/gesture.ts';
import { findNode } from 'oak-format/engine/model/ops.js';
import { useDoc } from '../../store/doc';
import { useSelection } from '../../store/selection';
import { setupDom } from '../../test/setup-dom';
import { docNow } from '../inspector/parts/test-utils';
import { hit, stage, type Stage } from './canvas-fixture';
import { GesturePainter, type PeerGesture } from './gesture-layer';
import { GestureRecorder } from './gesture-record';
import { GestureSession } from './gesture-session';
import { finishGesture, moveGesture, planFor, restoreGesture, startGesture, type Gesture } from './gestures';
import { setActiveCanvas } from './registry';

setupDom();

let st: Stage;
let other: SVGSVGElement;
let sent: GestureFrame[];
let session: GestureSession;
let painter: GesturePainter;

const pointer = (target: Element, x: number, y: number, shiftKey = false) => ({ target, clientX: x, clientY: y, shiftKey, altKey: false });
const flush = async (): Promise<void> => {
  await Promise.resolve();
  vi.advanceTimersByTime(GESTURE_FRAME_MS);
};
const last = (): GestureFrame => {
  const f = sent.at(-1);
  if (!f) throw new Error('sin cuadros');
  return f;
};
let shown: readonly PeerGesture[] = [];
const show = (): void => {
  shown = [{ clientId: 'ana', name: 'Ana', color: '#c2255c', frame: last() }];
  painter.draw();
};

async function run(plan: ReturnType<typeof planFor>, to: { x: number; y: number; shift?: boolean }): Promise<Gesture> {
  if (!plan) throw new Error('sin plan');
  const g = startGesture(st.svg, plan);
  if (!g) throw new Error('sin gesto');
  session.begin('drag', st.svg);
  moveGesture(st.svg, g, pointer(st.svg, to.x, to.y, to.shift));
  session.changed();
  await flush();
  return g;
}

describe('a gesture seen from another tab', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    st = stage();
    other = st.svg.cloneNode(true) as SVGSVGElement;
    Object.defineProperty(other, 'getScreenCTM', { value: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) });
    document.body.appendChild(other);
    sent = [];
    painter = new GesturePainter({ gestures: () => shown, svg: () => other, isLocal: () => false, mute: (w) => w() });
    session = new GestureSession({
      svg: () => st.svg,
      page: () => null,
      canEdit: () => true,
      nextOpen: () => false,
      docText: () => useDoc.getState().text,
      send: (f) => sent.push(f),
      recorder: new GestureRecorder(),
    });
  });
  afterEach(() => {
    session.dispose();
    setActiveCanvas(undefined);
    vi.useRealTimers();
  });

  it('a node drag moves the same node there while it runs, then ends as a commit of the written move', async () => {
    const g = await run(planFor(st.svg, pointer(hit(st.svg, 'g.oak-node[data-id="b"] rect'), 250, 25)), { x: 290, y: 85 });
    show();
    const there = other.querySelector('g.oak-node[data-id="b"]');
    expect(there?.getAttribute('transform')).toBe(hit(st.svg, 'g.oak-node[data-id="b"]').getAttribute('transform'));
    expect(there?.getAttribute('transform')).toMatch(/^translate\(/);
    expect(other.querySelector('g.oak-node[data-id="a"]')?.hasAttribute('transform')).toBe(false);
    expect(useDoc.getState().past).toHaveLength(0);
    finishGesture(st.svg, g);
    session.end();
    expect(last().end).toBe('commit');
    expect(findNode(docNow(), 'b')).toBeDefined();
  });

  it('a multiple selection moves together there, and a cancel puts it all back', async () => {
    useSelection.getState().select({ kind: 'node', ids: ['a', 'b'] });
    const g = await run(planFor(st.svg, pointer(hit(st.svg, 'g.oak-node[data-id="a"] rect'), 50, 25)), { x: 50, y: 125 });
    show();
    const moved = [...other.querySelectorAll('g.oak-node[transform]')].map((n) => n.getAttribute('data-id'));
    expect(moved).toEqual(['a', 'b']);
    restoreGesture(st.svg, g);
    session.end();
    expect(last().end).toBe('cancel');
  });

  it('a selection box shows as the same box there, in the author\'s color', async () => {
    const g = await run(planFor(st.svg, pointer(st.svg, -20, -20, true)), { x: 250, y: 30, shift: true });
    show();
    const box = other.querySelector('.ov-gestures .pg rect.ghost');
    expect(box?.getAttribute('width')).toBe(st.svg.querySelector('.ov-drop .ghost')?.getAttribute('width'));
    expect(other.querySelector('.ov-gestures .pg')?.getAttribute('style')).toContain('#c2255c');
    finishGesture(st.svg, g);
  });

  it('a new connection shows its rubber band there', async () => {
    const g = await run({ mode: 'connect', from: 'a', p0: { x: 100, y: 25 } }, { x: 180, y: 140 });
    show();
    expect(other.querySelector('.ov-gestures .pg path.wire')?.getAttribute('d')).toBe('M100 25L180 140');
    moveGesture(st.svg, g, { target: null, clientX: 450, clientY: 25, shiftKey: false, altKey: false });
    session.changed();
    await flush();
    show();
    expect(other.querySelector('.ov-gestures .pg path.aim-line')).not.toBeNull();
    expect(other.querySelector('.ov-gestures .pg rect.aim-box')).not.toBeNull();
    restoreGesture(st.svg, g);
  });
});
