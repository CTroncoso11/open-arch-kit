// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isPageInUse, onlyDockMoved, PanZoom } from './view';

interface FakeRun {
  playState: AnimationPlayState;
  onfinish: (() => void) | null;
  cancel: () => void;
}

function gliding() {
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
  const run: FakeRun = { playState: 'running', onfinish: null, cancel: () => undefined };
  document.body.style.transform = 'translate(0px,0px) scale(1)';
  Object.assign(document.body, { animate: () => run });
  const painted = vi.fn();
  const view = new PanZoom(() => document, () => ({ w: 800, h: 600 }), painted);
  return { frames, run, painted, view };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('PanZoom glide', () => {
  it('lays out what floats over the drawing on every frame of a glide, and once more when it ends', () => {
    const { frames, run, painted, view } = gliding();

    view.glide(() => view.panBy(120, 40));
    expect(painted).toHaveBeenCalledTimes(1);
    frames.shift()?.(0);
    frames.shift()?.(16);
    expect(painted).toHaveBeenCalledTimes(3);
    run.playState = 'finished';
    run.onfinish?.();
    frames.shift()?.(32);
    expect(painted).toHaveBeenCalledTimes(4);
    expect(frames).toHaveLength(0);
  });

  it('stops following when the user takes the view over', () => {
    const { frames, run, painted, view } = gliding();

    view.glide(() => view.panBy(120, 40));
    view.panBy(5, 5);
    const calls = painted.mock.calls.length;
    frames.shift()?.(0);
    run.onfinish?.();
    expect(painted).toHaveBeenCalledTimes(calls);
  });
});

it('isPageInUse is false only while a browser says that nobody touched the page', () => {
  for (const hasBeenActive of [false, true]) {
    vi.stubGlobal('navigator', { userActivation: { hasBeenActive } });
    expect(isPageInUse()).toBe(hasBeenActive);
  }
  vi.stubGlobal('navigator', {});
  expect(isPageInUse()).toBe(true);
});

describe('onlyDockMoved', () => {
  const room = { width: 800, windowHeight: 768, animating: true };

  it('is what the timeline and the pick bar do to the canvas, and nothing else', () => {
    expect(onlyDockMoved(room, { ...room })).toBe(true);
    expect(onlyDockMoved(undefined, room)).toBe(false);
    expect(onlyDockMoved({ ...room, animating: false }, room)).toBe(false);
    expect(onlyDockMoved(room, { ...room, animating: false })).toBe(false);
    expect(onlyDockMoved(room, { ...room, width: 600 })).toBe(false);
    expect(onlyDockMoved(room, { ...room, windowHeight: 600 })).toBe(false);
  });
});
