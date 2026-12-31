// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { holdWhileRecent, LIVE_TABS } from './live-tabs';

/** The channel of the other tabs, without a thread behind. */
class FakeChannel {
  static all: FakeChannel[] = [];
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  sent: unknown[] = [];
  constructor() {
    FakeChannel.all.push(this);
  }
  postMessage(data: unknown): void {
    this.sent.push(data);
  }
  close(): void {
    this.onmessage = null;
  }
}

let isHidden = false;
const show = (visible: boolean): void => {
  isHidden = !visible;
  document.dispatchEvent(new Event('visibilitychange'));
};
const others = (count: number, name = 'tab'): void => {
  for (let i = 0; i < count; i++) FakeChannel.all[0]?.onmessage?.({ data: `${name}-${i}` });
};

beforeEach(() => {
  FakeChannel.all = [];
  isHidden = false;
  vi.stubGlobal('BroadcastChannel', FakeChannel);
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => isHidden);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function hold() {
  const close = vi.fn();
  const connect = vi.fn(() => close);
  return { close, connect, stop: holdWhileRecent(connect) };
}

it('a hidden tab leaves its connection when enough others were seen after it, and takes it again when it is seen', () => {
  const { close, connect, stop } = hold();
  show(false);
  others(LIVE_TABS - 1);
  others(LIVE_TABS - 1);
  expect(close).not.toHaveBeenCalled();
  others(LIVE_TABS);
  expect(close).toHaveBeenCalledTimes(1);
  show(true);
  expect(connect).toHaveBeenCalledTimes(2);
  stop();
  expect(close).toHaveBeenCalledTimes(2);
});

it('the tab on the screen keeps its connection, and tells the others when it is seen', () => {
  const { close, connect, stop } = hold();
  others(10);
  expect(close).not.toHaveBeenCalled();
  show(false);
  show(true);
  expect(connect).toHaveBeenCalledTimes(1);
  expect(FakeChannel.all[0]?.sent).toHaveLength(2);
  stop();
});

it('works in a browser without channels between tabs', () => {
  vi.stubGlobal('BroadcastChannel', undefined);
  const { close, connect, stop } = hold();
  show(false);
  show(true);
  expect(connect).toHaveBeenCalledTimes(1);
  stop();
  expect(close).toHaveBeenCalledTimes(1);
});
