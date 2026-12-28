import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GESTURE_HOLD_MS, GESTURE_STALE_MS, type GestureFrame } from '../../../src/gesture.ts';
import { useGestures } from './gestures';

const frame = (seq: number, over: Partial<GestureFrame> = {}): GestureFrame => ({ seq, page: null, kind: 'drag', sets: [], shapes: [], ...over });
const remote = (): string[] => Object.keys(useGestures.getState().remote);
const receive = (seq: number, over: Partial<GestureFrame> = {}, now = 0): void => useGestures.getState().receive('bea', 'a.json', frame(seq, over), now);

describe('gestures store', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    useGestures.getState().reset();
  });
  afterEach(() => {
    useGestures.getState().reset();
    vi.useRealTimers();
  });

  it('keeps the newest frame of each person and ignores one that arrives late', () => {
    receive(2, { kind: 'drop' });
    receive(1);
    expect(useGestures.getState().remote.bea).toMatchObject({ file: 'a.json', frame: { seq: 2, kind: 'drop' } });
  });

  it('drops a cancelled gesture at once, and a frame older than the cancel cannot bring it back', () => {
    receive(5);
    receive(7, { end: 'cancel' });
    receive(6);
    expect(remote()).toEqual([]);
  });

  it('holds a committed gesture until the render of its change releases it', () => {
    receive(1);
    receive(2, { end: 'commit' });
    useGestures.getState().sweep(GESTURE_HOLD_MS - 1);
    expect(remote()).toEqual(['bea']);
    useGestures.getState().release(10);
    expect(remote()).toEqual([]);
  });

  it('drops a committed gesture at once when the document already changed since it started', () => {
    receive(1, { kind: 'type' });
    useGestures.getState().release(10);
    receive(2, { kind: 'type', end: 'commit' }, 20);
    expect(remote()).toEqual([]);
  });

  it('a render keeps gestures still running, and an end for a gesture never seen shows nothing', () => {
    receive(1);
    useGestures.getState().release(10);
    expect(remote()).toEqual(['bea']);
    useGestures.getState().receive('ana', 'a.json', frame(9, { end: 'commit' }), 0);
    expect(remote()).toEqual(['bea']);
  });

  it('forgets a gesture without frames for GESTURE_STALE_MS, by its own timer', () => {
    receive(1);
    vi.advanceTimersByTime(GESTURE_STALE_MS - 10);
    receive(2, {}, GESTURE_STALE_MS - 10);
    vi.advanceTimersByTime(GESTURE_STALE_MS - 20);
    expect(remote()).toEqual(['bea']);
    vi.advanceTimersByTime(20);
    expect(remote()).toEqual([]);
  });

  it('forgets a held commit after GESTURE_HOLD_MS when no render comes', () => {
    receive(1);
    receive(2, { end: 'commit' });
    vi.advanceTimersByTime(GESTURE_HOLD_MS);
    expect(remote()).toEqual([]);
  });

  const seq = (): number | undefined => useGestures.getState().remote.bea?.frame.seq;
  const late = (n: number, over: Partial<GestureFrame> = {}, wait = 60): void => useGestures.getState().receive('bea', 'a.json', frame(n, over), Date.now(), wait);

  it('holds the frames back as long as the pointer of their author, in order and with their pace', () => {
    late(1);
    vi.advanceTimersByTime(30);
    late(2);
    vi.advanceTimersByTime(29);
    expect(seq()).toBeUndefined();
    vi.advanceTimersByTime(1);
    expect(seq()).toBe(1);
    vi.advanceTimersByTime(30);
    expect(seq()).toBe(2);
  });

  it('a frame that waits less than the one before it does not pass it', () => {
    late(1);
    late(2, {}, 0);
    expect(seq()).toBeUndefined();
    vi.advanceTimersByTime(60);
    expect(seq()).toBe(2);
  });

  it('ends at once a gesture whose change is drawn already, without waiting', () => {
    late(1);
    vi.advanceTimersByTime(60);
    useGestures.getState().release();
    late(2);
    late(3, { end: 'commit' });
    expect(remote()).toEqual([]);
  });

  it('the render of the change ends a commit that was waiting, and leaves the frames of the others alone', () => {
    late(1);
    vi.advanceTimersByTime(60);
    late(2, { end: 'commit' });
    useGestures.getState().receive('ana', 'a.json', frame(1), Date.now(), 60);
    useGestures.getState().release();
    expect(remote()).toEqual([]);
    vi.advanceTimersByTime(60);
    expect(remote()).toEqual(['ana']);
  });

  it('a drag ends with the render of its change even when the change comes before its last frame', () => {
    late(1);
    vi.advanceTimersByTime(60);
    late(2);
    useGestures.getState().changed('bea', 'old');
    expect(seq()).toBe(1);
    useGestures.getState().release(Date.now(), 'new');
    expect(remote()).toEqual([]);
    vi.advanceTimersByTime(60);
    late(3, { end: 'commit' });
    vi.advanceTimersByTime(60);
    expect(remote()).toEqual([]);
    late(4);
    vi.advanceTimersByTime(60);
    expect(seq()).toBe(4);
  });

  it('a drag stays where it was left until the change of its own author is drawn, whatever else is drawn', () => {
    const signed = (n: number, over: Partial<GestureFrame> = {}): void => useGestures.getState().receive('bea', 'a.json', frame(n, over), Date.now(), 0, true);
    signed(1);
    useGestures.getState().release(Date.now(), 'change of ana');
    signed(2, { end: 'commit' });
    expect(seq()).toBe(2);
    useGestures.getState().changed('bea', 'change of ana');
    useGestures.getState().release(Date.now(), 'change of ana');
    expect(seq()).toBe(2);
    useGestures.getState().release(Date.now(), 'change of bea');
    expect(remote()).toEqual([]);
  });

  it('a change made in the middle of a drag does not end it', () => {
    receive(1);
    useGestures.getState().changed('bea', 'old');
    receive(2);
    useGestures.getState().release(0, 'new');
    expect(remote()).toEqual(['bea']);
  });

  it('typing goes on after a change of the document', () => {
    receive(1, { kind: 'type' });
    useGestures.getState().changed('bea', 'old');
    useGestures.getState().release(10, 'new');
    expect(remote()).toEqual(['bea']);
  });

  it('forgets what was waiting when its author leaves', () => {
    late(1);
    useGestures.getState().drop('bea');
    vi.advanceTimersByTime(60);
    expect(remote()).toEqual([]);
  });

  it('drops the gesture of someone who left, and a null frame ends it too', () => {
    receive(1);
    useGestures.getState().drop('bea');
    expect(remote()).toEqual([]);
    receive(2);
    useGestures.getState().receive('bea', 'a.json', null, 0);
    expect(remote()).toEqual([]);
  });
});
