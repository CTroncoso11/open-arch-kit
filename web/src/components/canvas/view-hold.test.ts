// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PanZoom } from './view';

const viewOf = (doc: () => Document): PanZoom => new PanZoom(doc, () => ({ w: 800, h: 600 }), () => undefined);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('keeps the picture while the view moves, and paints it sharp when it rests', () => {
  const view = viewOf(() => document);
  for (let i = 0; i < 5; i++) {
    view.hold();
    vi.advanceTimersByTime(100);
    expect(document.body.style.willChange).toBe('transform');
  }
  vi.advanceTimersByTime(100);
  expect(document.body.style.willChange).toBe('');
});

it('lets go of a drawing that is no longer the one on screen', () => {
  const [a, b] = [document.implementation.createHTMLDocument(), document.implementation.createHTMLDocument()];
  let shown = a;
  const view = viewOf(() => shown);
  view.hold();
  shown = b;
  view.hold();
  expect([a.body.style.willChange, b.body.style.willChange]).toEqual(['', 'transform']);
  vi.advanceTimersByTime(200);
  expect(b.body.style.willChange).toBe('');
});
