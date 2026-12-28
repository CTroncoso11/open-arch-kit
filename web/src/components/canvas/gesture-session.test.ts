// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GESTURE_FRAME_MS, GESTURE_HEARTBEAT_MS, type GestureFrame } from '../../../../src/gesture.ts';
import { useGestures } from '../../store/gestures';
import { GestureRecorder } from './gesture-record';
import { GestureSession } from './gesture-session';
import { drawWire, layer } from './overlay';

let svg: SVGSVGElement;
let sent: GestureFrame[];
let text: string;
let editable: boolean;
let menu: boolean;
let session: GestureSession;

beforeAll(() => {
  if (typeof CSS === 'undefined') vi.stubGlobal('CSS', { escape: (s: string) => s });
});

const settle = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
};
const node = (): Element => svg.querySelector('g[data-id="a"]') ?? svg;

describe('GestureSession', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '<svg data-oak="flow"><g class="oak-node" data-id="a" data-x="0" data-y="0" data-w="10" data-h="10"><rect/></g></svg>';
    const found = document.querySelector('svg');
    if (!(found instanceof SVGSVGElement)) throw new Error('sin svg');
    svg = found;
    sent = [];
    text = 'v1';
    editable = true;
    menu = false;
    useGestures.getState().setDraft(undefined);
    session = new GestureSession({
      svg: () => svg,
      page: () => 'p1',
      canEdit: () => editable,
      nextOpen: () => menu,
      docText: () => text,
      send: (f) => sent.push(f),
      recorder: new GestureRecorder(),
    });
  });
  afterEach(() => {
    session.dispose();
    vi.useRealTimers();
  });

  it('sends a drag as it goes, at most once per frame time, the last position included', async () => {
    session.begin('drag', svg);
    await settle();
    for (const x of [1, 2, 3]) {
      node().setAttribute('transform', `translate(${x} 0)`);
      session.changed();
      await settle();
    }
    expect(sent.map((f) => f.sets[0]?.value ?? null)).toEqual([null]);
    vi.advanceTimersByTime(GESTURE_FRAME_MS);
    expect(sent.map((f) => f.sets[0]?.value ?? null)).toEqual([null, 'translate(3 0)']);
    expect(sent[1]).toMatchObject({ page: 'p1', kind: 'drag', sets: [{ attr: 'transform', add: false, at: [['id', 'oak-node', 'a']] }] });
    expect(sent[1]?.seq).toBeGreaterThan(sent[0]?.seq ?? Infinity);
  });

  it('repeats the frame while the pointer holds still, so the others do not take it as gone', async () => {
    session.begin('drag', svg);
    await settle();
    vi.advanceTimersByTime(GESTURE_HEARTBEAT_MS * 2 + 1);
    expect(sent).toHaveLength(3);
    expect(new Set(sent.map((f) => f.seq)).size).toBe(3);
  });

  it('ends with a commit when the document changed, and with a cancel when it did not', async () => {
    session.begin('drag', svg);
    await settle();
    node().setAttribute('transform', 'translate(9 0)');
    text = 'v2';
    session.end();
    expect(sent.at(-1)).toMatchObject({ end: 'commit', sets: [{ value: 'translate(9 0)' }] });
    vi.advanceTimersByTime(GESTURE_FRAME_MS);
    session.begin('drop');
    await settle();
    drawWire(svg, { x: 0, y: 0 }, { x: 1, y: 1 });
    session.end();
    expect(sent.at(-1)).toMatchObject({ kind: 'drop', end: 'cancel' });
    vi.advanceTimersByTime(GESTURE_HEARTBEAT_MS * 3);
    expect(sent.at(-1)?.end).toBe('cancel');
  });

  it('keeps the marks the others last saw in a commit end, so the ghost stays until the new element shows', async () => {
    session.begin('drop');
    layer(svg, 'drop').innerHTML = '<rect class="ghost" x="1" y="1" width="5" height="5"/>';
    session.changed();
    await settle();
    vi.advanceTimersByTime(GESTURE_FRAME_MS);
    layer(svg, 'drop').replaceChildren();
    text = 'v2';
    session.end();
    expect(sent.at(-1)).toMatchObject({ end: 'commit', shapes: [{ tag: 'rect', attrs: { class: 'ghost' } }] });
  });

  it('sends what is typed and the "what comes next" ghost, and ends them when they close', async () => {
    menu = true;
    session.changed();
    await settle();
    expect(sent.at(-1)?.kind).toBe('next');
    useGestures.getState().setDraft({ box: { x: 0, y: 0, w: 50, h: 20 }, value: 'Cobrar' });
    vi.advanceTimersByTime(GESTURE_FRAME_MS);
    session.changed();
    await settle();
    expect(sent.at(-1)).toMatchObject({ kind: 'type', text: { value: 'Cobrar' } });
    useGestures.getState().setDraft(undefined);
    menu = false;
    text = 'v2';
    vi.advanceTimersByTime(GESTURE_FRAME_MS);
    session.changed();
    await settle();
    expect(sent.at(-1)).toMatchObject({ end: 'commit', text: { value: 'Cobrar' } });
  });

  it('sends nothing for someone who may not edit the drawing', async () => {
    editable = false;
    session.begin('drag', svg);
    node().setAttribute('transform', 'translate(9 0)');
    session.changed();
    await settle();
    vi.advanceTimersByTime(GESTURE_HEARTBEAT_MS * 2);
    session.end();
    expect(sent).toEqual([]);
  });

  it('says cancel when the tab closes mid-gesture', async () => {
    session.begin('drag', svg);
    await settle();
    session.dispose();
    expect(sent.at(-1)?.end).toBe('cancel');
  });
});
