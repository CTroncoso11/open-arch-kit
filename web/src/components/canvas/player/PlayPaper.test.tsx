// @vitest-environment jsdom
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCanvas } from '../../../store/canvas';
import { useDoc } from '../../../store/doc';
import { useUi } from '../../../store/ui';
import { setupDom } from '../../../test/setup-dom';
import { PlayPaper } from './PlayPaper';
import { usePlayer } from './store';

setupDom();

const FRAME = { x: 0, y: 0, w: 400, h: 200 };

function show() {
  const { container, unmount } = render(
    <PlayPaper frame={FRAME} isReady drawn={() => undefined}>
      <i />
    </PlayPaper>,
  );
  const paper = container.firstElementChild;
  const sheet = paper?.lastElementChild;
  if (!paper || !(sheet instanceof HTMLElement)) throw new Error('no paper');
  return { paper, place: () => sheet.style.transform, unmount };
}

beforeEach(() => {
  useUi.setState({ viewport: 1440, viewportHeight: 900 });
  Object.defineProperty(Element.prototype, 'clientWidth', { configurable: true, get: () => 1440 });
  Object.defineProperty(Element.prototype, 'clientHeight', { configurable: true, get: () => 900 });
  Object.defineProperty(Element.prototype, 'setPointerCapture', { configurable: true, value: vi.fn() });
});

afterEach(() => {
  for (const key of ['clientWidth', 'clientHeight', 'setPointerCapture']) Reflect.deleteProperty(Element.prototype, key);
});

describe('the zoom of what plays', () => {
  it('is the one of the drawing on screen, and none when it goes away', () => {
    const { paper, unmount } = show();
    expect(usePlayer.getState().zoom).toBe(1);
    fireEvent.wheel(paper, { deltaY: -200 });
    expect(usePlayer.getState().zoom).toBeCloseTo(Math.exp(0.4));
    expect(useCanvas.getState().zoom).toBe(1);
    unmount();
    expect(usePlayer.getState().zoom).toBeUndefined();
  });

  it('goes back to the real size and fits when the canvas is asked for it', () => {
    const { paper, place } = show();
    const start = place();
    fireEvent.wheel(paper, { deltaY: -200 });
    act(() => useCanvas.getState().requestZoom(1 / (usePlayer.getState().zoom ?? 1)));
    expect(usePlayer.getState().zoom).toBeCloseTo(1);
    fireEvent.wheel(paper, { deltaY: 900, clientX: 10, clientY: 10 });
    act(() => useCanvas.getState().requestFit());
    expect(place()).toBe(start);
  });
});

describe('a drag of what plays', () => {
  const press = (paper: Element, button: number): void => void fireEvent.pointerDown(paper, { pointerType: 'mouse', button, buttons: button === 2 ? 2 : 1, clientX: 700, clientY: 800 });
  const move = (paper: Element, buttons: number): void => void fireEvent.pointerMove(paper, { pointerType: 'mouse', buttons, clientX: 600, clientY: 500 });

  it('moves it with the button down', () => {
    const { paper, place } = show();
    const start = place();
    press(paper, 0);
    move(paper, 1);
    expect(place()).not.toBe(start);
  });

  it('ends when the button came up over something else, and the right button moves nothing', () => {
    const { paper, place } = show();
    const start = place();
    press(paper, 0);
    move(paper, 0);
    press(paper, 2);
    move(paper, 2);
    expect(place()).toBe(start);
  });
});

it('the player closes when another file opens, and not when the page changes', () => {
  useDoc.setState({ file: 'uno.oak' });
  usePlayer.getState().play('walkthrough');
  useDoc.setState({ page: 'otra' });
  expect(usePlayer.getState().preset).toBe('walkthrough');
  useDoc.setState({ file: 'dos.oak' });
  expect(usePlayer.getState().preset).toBeUndefined();
});
