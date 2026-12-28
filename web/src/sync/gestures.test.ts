// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyAwarenessUpdate, Awareness, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';
import * as Y from 'yjs';
import type { GestureFrame } from '../../../src/gesture.ts';
import { PANEL_CLIENT_ID } from '../api/panel';
import { useDoc } from '../store/doc';
import { useGestures } from '../store/gestures';
import { usePresence } from '../store/presence';
import { json, stubFetch } from '../test/setup-dom';
import { publishGesture, setGestureReporter } from './gesture-port';
import { useMode } from './mode';
import { bindGestures, bindPresence, writeGesture, writePresence } from './presence';

const frame = (seq: number, over: Partial<GestureFrame> = {}): GestureFrame => ({ seq, page: null, kind: 'drag', sets: [], shapes: [], ...over });
const deliver = (to: Awareness, from: Awareness): void => applyAwarenessUpdate(to, encodeAwarenessUpdate(from, [from.clientID]), 'remote');

describe('gestures over awareness', () => {
  let mine: Awareness;
  let theirs: Awareness;
  let stops: (() => void)[];
  beforeEach(() => {
    mine = new Awareness(new Y.Doc());
    theirs = new Awareness(new Y.Doc());
    writePresence(theirs, 'u-bea', { name: 'Bea', color: '#1864ab', selection: [], page: null });
    stops = [];
  });
  afterEach(() => {
    for (const stop of stops) stop();
    mine.destroy();
    theirs.destroy();
  });

  it('feeds the others\' frames to the store, keeps the rest of their state, and drops them when they leave', () => {
    stops.push(bindGestures(mine, 'doc.json'));
    writeGesture(theirs, frame(4, { kind: 'drop' }));
    deliver(mine, theirs);
    expect(useGestures.getState().remote[String(theirs.clientID)]).toMatchObject({ file: 'doc.json', frame: { seq: 4, kind: 'drop' } });
    expect(theirs.getLocalState()).toMatchObject({ user: { name: 'Bea' }, gesture: { seq: 4 } });
    removeAwarenessStates(mine, [theirs.clientID], 'remote');
    expect(useGestures.getState().remote).toEqual({});
  });

  it('a change of the document by who drags ends the drag when it is drawn', () => {
    stops.push(bindGestures(mine, 'doc.json'));
    writeGesture(theirs, frame(4));
    deliver(mine, theirs);
    theirs.doc.getMap('doc').set('x', 1);
    Y.applyUpdate(mine.doc, Y.encodeStateAsUpdate(theirs.doc), 'remote');
    expect(Object.keys(useGestures.getState().remote)).toEqual([String(theirs.clientID)]);
    useGestures.getState().release(Date.now(), `${useDoc.getState().text} `);
    expect(useGestures.getState().remote).toEqual({});
  });

  it('feeds the gesture the agent writes in its awareness like any other peer\'s', () => {
    stops.push(bindGestures(mine, 'doc.json'));
    theirs.setLocalState({ user: { id: 'agent', name: 'Agente · Claude', color: '#ae4f2c' }, gesture: frame(40) });
    deliver(mine, theirs);
    expect(useGestures.getState().remote[String(theirs.clientID)]).toMatchObject({ file: 'doc.json', frame: { seq: 40, kind: 'drag' } });
  });

  it('ignores an invalid frame and this tab\'s own', () => {
    stops.push(bindGestures(mine, 'doc.json'));
    writeGesture(mine, frame(1));
    theirs.setLocalState({ ...theirs.getLocalState(), gesture: { seq: 2, kind: 'drag', sets: 'x' } });
    deliver(mine, theirs);
    expect(useGestures.getState().remote).toEqual({});
  });

  it('keeps the presence store still when only a gesture changed, so React does not render per frame', () => {
    stops.push(bindPresence(mine, 'doc.json'));
    deliver(mine, theirs);
    const peers = usePresence.getState().peers;
    expect(Object.values(peers).map((p) => p.name)).toEqual(['Bea']);
    writeGesture(theirs, frame(5));
    deliver(mine, theirs);
    expect(usePresence.getState().peers).toBe(peers);
    writePresence(theirs, 'u-bea', { name: 'Bea', color: '#1864ab', selection: ['a'], page: null });
    deliver(mine, theirs);
    expect(usePresence.getState().peers).not.toBe(peers);
  });
});

describe('publishGesture', () => {
  afterEach(() => {
    setGestureReporter(undefined);
    useMode.setState({ mode: undefined });
  });

  it('in files mode sends one request at a time, in order, and only the newest frame waits', async () => {
    useMode.setState({ mode: 'files' });
    useDoc.setState({ file: 'a.json' });
    let open: (() => void)[] = [];
    const calls = stubFetch(() => json({ ok: true }));
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input, init) => {
      calls.push({ url: String(input), method: init?.method ?? 'GET', body: JSON.parse(String(init?.body)) });
      await new Promise<void>((done) => open.push(done));
      return json({ ok: true });
    });
    for (const seq of [1, 2, 3, 4]) publishGesture(frame(seq));
    expect(calls.map((c) => c.body)).toEqual([{ clientId: PANEL_CLIENT_ID, file: 'a.json', frame: frame(1) }]);
    const release = async (): Promise<void> => {
      const pending = open;
      open = [];
      for (const done of pending) done();
      await new Promise((r) => setTimeout(r, 0));
    };
    await release();
    expect(calls).toHaveLength(2);
    await release();
    expect(calls.map((c) => c.url)).toEqual(['/api/gesture', '/api/gesture']);
    expect(calls.map((c) => (c.body as { frame: GestureFrame }).frame.seq)).toEqual([1, 4]);
  });

  it('in collaborative mode writes awareness, and nothing goes out before the mode is known', () => {
    const report = vi.fn<(f: GestureFrame) => void>();
    setGestureReporter(report);
    publishGesture(frame(1));
    useMode.setState({ mode: 'local' });
    publishGesture(frame(2));
    expect(report.mock.calls).toEqual([[frame(2)]]);
  });
});
