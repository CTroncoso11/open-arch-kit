// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCanvas } from '../../store/canvas';
import { useUi } from '../../store/ui';
import { placeAt } from '../../test/inplace';
import { setupDom } from '../../test/setup-dom';
import { cardPlace, InlineTextEditor, intoFree, isTooSmall, type ScreenRect } from './InlineTextEditor';
import { setActiveCanvas } from './registry';

setupDom();

const STAGE = { w: 1000, h: 800 };
const INSETS = { top: 76, right: 76, bottom: 84, left: 12 };

describe('intoFree', () => {
  it.each([
    ['is free already', { left: 100, top: 100, width: 150, height: 40 }, { x: 0, y: 0 }],
    ['is under the islands', { left: 100, top: 20, width: 150, height: 40 }, { x: 0, y: 56 }],
    ['is under the rail and the dock', { left: 900, top: 740, width: 150, height: 40 }, { x: -126, y: -64 }],
    ['is larger than the free part: its start is seen', { left: -300, top: 300, width: 1200, height: 40 }, { x: 312, y: 0 }],
  ])('moves the drawing for a text that %s', (_, rect, by) => expect(intoFree(rect, STAGE, INSETS)).toEqual(by));
});

describe('isTooSmall', () => {
  it.each([
    ['a tiny text under a finger', 13, 0.35, true, true],
    ['a text that makes an iPhone zoom', 15, 1, true, true],
    ['a large text under a finger', 16, 1, true, false],
    ['a tiny text on a large screen', 13, 0.5, false, true],
    ['a small text at its own size on a large screen', 10, 1, false, false],
  ])('%s', (_, size, zoom, isTouch, isSmall) => expect(isTooSmall(size, zoom, isTouch)).toBe(isSmall));
});

describe('cardPlace', () => {
  const phone = { w: 390, h: 664 };
  const insets = { top: 76, right: 12, bottom: 84, left: 12 };
  it.each([
    ['on the middle of its element', { left: 172, top: 310, width: 46, height: 6 }, { left: 75, top: 290, width: 240 }],
    ['inside the free part', { left: 360, top: 640, width: 46, height: 6 }, { left: 138, top: 468, width: 240 }],
  ])('%s', (_, rect, place) => expect(cardPlace(rect, phone, insets)).toEqual(place));
});

describe('the editor on a phone', () => {
  const BOX = { x: 10, y: 20, w: 120, h: 40 };
  const reveal = vi.fn();
  const panBy = vi.fn();
  const show = (rect: ScreenRect, zoom: number): void => {
    render(createElement(InlineTextEditor, { text: 'Pagos', place: { ...placeAt(rect), zoom }, label: 'Renombrar', multiline: false, box: BOX, onDone: () => undefined }));
  };

  beforeEach(() => {
    vi.useFakeTimers();
    reveal.mockClear();
    panBy.mockClear();
    useUi.getState().setViewport(390, 664);
    setActiveCanvas({ svg: () => undefined, centerPoint: () => undefined, cancelGesture: () => false, reveal, panBy });
    const stage = document.createElement('div');
    Object.defineProperties(stage, { clientWidth: { value: 390 }, clientHeight: { value: 664 } });
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', { configurable: true, get: () => stage });
  });
  afterEach(() => {
    vi.useRealTimers();
    setActiveCanvas(undefined);
    Reflect.deleteProperty(HTMLElement.prototype, 'offsetParent');
  });

  it('writes a tiny text in a card, and the drawing stays as it is', () => {
    useCanvas.setState({ zoom: 0.4 });
    const { tick } = useCanvas.getState().zoomBy;
    show({ left: 172, top: 310, width: 46, height: 6 }, 0.4);
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByRole('textbox', { name: 'Renombrar' }).style.fontSize).toBe('16px');
    expect(useCanvas.getState().zoomBy.tick).toBe(tick);
    expect(reveal).not.toHaveBeenCalled();
    expect(panBy).not.toHaveBeenCalled();
  });

  it('goes over the keyboard when it comes up', () => {
    const view = Object.assign(new EventTarget(), { scale: 1, height: window.innerHeight, offsetTop: 0 });
    vi.stubGlobal('visualViewport', view);
    show({ left: 100, top: 500, width: 160, height: 50 }, 1.4);
    expect(reveal).not.toHaveBeenCalled();
    expect(panBy).not.toHaveBeenCalled();
    act(() => {
      view.height -= 300;
      view.dispatchEvent(new Event('resize'));
    });
    act(() => vi.advanceTimersByTime(1000));
    expect(panBy).toHaveBeenCalledExactlyOnceWith(0, 664 - 300 - 12 - 550);
  });
});
