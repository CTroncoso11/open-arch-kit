import { describe, expect, it } from 'vitest';
import { GestureMessageSchema, RelayedGestureSchema, boundGesture, fitGesture, MAX_GESTURE_CHARS, type Address, type GestureFrame } from './gesture.js';

const frame = (over: Partial<GestureFrame> = {}): GestureFrame => ({ seq: 1, page: null, kind: 'drag', sets: [], shapes: [], ...over });
const nodes = (n: number): Address[] => Array.from({ length: n }, (_, i): Address => ['id', 'oak-node', `node-${i}`]);
const size = (f: GestureFrame): number => JSON.stringify(f).length;

describe('boundGesture', () => {
  it('keeps a valid frame as it is', () => {
    const f = frame({ sets: [{ attr: 'd', value: 'M0 0L1 1', add: false, at: [['index', 'oak-edge', '3', 0]] }], text: { box: { x: 1, y: 2, w: 3, h: 4 }, value: 'Hola' } });
    expect(boundGesture(f)).toEqual(f);
  });

  it.each([
    ['an unknown attribute', { ...frame(), sets: [{ attr: 'style', value: 'x', add: false, at: [] }] }],
    ['a class with markup', frame({ shapes: [{ tag: 'rect', attrs: { class: '<b>' } }] })],
    ['an unknown tag', { ...frame(), shapes: [{ tag: 'foreignObject', attrs: {} }] }],
    ['a deep address', frame({ sets: [{ attr: 'd', value: 'M0 0', add: false, at: [['id', '', 'a', 0, 0, 0, 0, 0, 0, 0, 0, 0]] }] })],
    ['more targets than allowed', frame({ sets: [{ attr: 'transform', value: 't', add: true, at: nodes(601) }] })],
    ['a frame over the size budget', frame({ text: { box: { x: 0, y: 0, w: 1, h: 1 }, value: 'x'.repeat(1999) }, shapes: Array.from({ length: 10 }, () => ({ tag: 'path' as const, attrs: { d: 'M'.repeat(3999) } })) })],
    ['no frame at all', 'gesto'],
  ])('refuses %s', (_label, raw) => {
    expect(boundGesture(raw)).toBeUndefined();
  });
});

describe('fitGesture', () => {
  it('leaves a small frame alone', () => {
    const f = frame({ sets: [{ attr: 'transform', value: 'translate(1 2)', add: false, at: nodes(3) }] });
    expect(fitGesture(f)).toEqual(f);
  });

  it('cuts the last targets until it fits the budget, then passes the schema', () => {
    const f = frame({
      sets: [
        { attr: 'transform', value: 'translate(1 2)', add: false, at: nodes(500) },
        { attr: 'd', value: 'M0 0L5 5', add: false, at: nodes(300) },
      ],
    });
    const fitted = fitGesture(f);
    expect(size(fitted)).toBeLessThanOrEqual(MAX_GESTURE_CHARS);
    expect(fitted.sets[0]?.at.slice(0, 10)).toEqual(nodes(10));
    expect(fitted.sets.reduce((n, s) => n + s.at.length, 0)).toBeLessThanOrEqual(600);
    expect(boundGesture(fitted)).toEqual(fitted);
  });

  it('drops shapes and then the text when targets are not enough', () => {
    const fitted = fitGesture(frame({ shapes: Array.from({ length: 64 }, () => ({ tag: 'path' as const, attrs: { d: `M${'1'.repeat(500)}` } })), end: 'commit' }));
    expect(size(fitted)).toBeLessThanOrEqual(MAX_GESTURE_CHARS);
    expect(fitted.shapes.length).toBeLessThan(64);
    expect(fitted.end).toBe('commit');
  });
});

describe('GestureMessageSchema', () => {
  it('refuses the reserved agent id from a tab but still relays it', () => {
    const message = { file: 'a.json', frame: null };
    expect(GestureMessageSchema.safeParse({ ...message, clientId: 'agent' }).success).toBe(false);
    expect(GestureMessageSchema.safeParse({ ...message, clientId: 'tab-1' }).success).toBe(true);
    expect(RelayedGestureSchema.safeParse({ ...message, clientId: 'agent' }).success).toBe(true);
  });
});
