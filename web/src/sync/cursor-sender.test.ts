import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readCursorMessage } from '../../../src/cursors.ts';
import { CursorSender } from './cursor-sender';

let people = 10;
let sent: string[] = [];
let sender: CursorSender;

beforeEach(() => {
  vi.useFakeTimers();
  people = 10;
  sent = [];
  const send = (message: Uint8Array): void => {
    const m = readCursorMessage(message.subarray(1));
    sent.push(m.kind === 'view' ? `view ${m.view.w}` : `${m.sample.state} ${m.sample.x}`);
  };
  sender = new CursorSender({ client: 1, send, people: () => people });
});
afterEach(() => {
  sender.stop();
  vi.useRealTimers();
});

describe('CursorSender', () => {
  it('sends the first move at once, one per round while it moves, and one «rest» when it stops', () => {
    for (let x = 1; x <= 10; x++) {
      sender.move({ x, y: 0 });
      vi.advanceTimersByTime(10);
    }
    vi.advanceTimersByTime(1000);
    expect(sent).toEqual(['move 1', 'move 3', 'move 6', 'move 9', 'move 10', 'rest 10']);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a frame without a move in the middle of a movement is not a stop', () => {
    people = 2;
    for (let x = 1; x <= 4; x++) {
      sender.move({ x, y: 0 });
      vi.advanceTimersByTime(33);
    }
    expect(sent).toEqual(['move 1', 'move 2', 'move 3', 'move 4']);
  });

  it('sends less often with many people', () => {
    people = 200;
    for (let x = 1; x <= 20; x++) {
      sender.move({ x, y: 0 });
      vi.advanceTimersByTime(10);
    }
    expect(sent).toEqual(['move 1', 'move 6', 'move 12', 'move 18']);
  });

  it('says once that it left the drawing', () => {
    sender.move({ x: 1, y: 0 });
    sender.move(null);
    sender.move(null);
    vi.advanceTimersByTime(1000);
    expect(sent).toEqual(['move 1', 'gone 1']);
  });

  it('says the view and the place again to a server that forgot them', () => {
    sender.look({ x: 0, y: 0, w: 640, h: 480 });
    sender.move({ x: 1, y: 0 });
    vi.advanceTimersByTime(1000);
    sent = [];
    sender.resume();
    expect(sent).toEqual(['view 640', 'rest 1']);
  });
});
