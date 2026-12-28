import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { progressFeed, type Progress } from './progress';

const usage = { input: 10, output: 2, cacheRead: 0, cacheWrite: 0 };
let frames: Map<number, () => void>;
const paint = (): void => {
  const now = [...frames.values()];
  frames.clear();
  for (const frame of now) frame();
};

beforeEach(() => {
  frames = new Map();
  let id = 0;
  vi.stubGlobal('requestAnimationFrame', (frame: () => void) => {
    frames.set(++id, frame);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (which: number) => frames.delete(which));
});
afterEach(() => void vi.unstubAllGlobals());

describe('progressFeed', () => {
  it('shows once in a frame what came in it', () => {
    const shown: Progress[] = [];
    const feed = progressFeed((progress) => shown.push(progress));
    for (const piece of 'hola a todos') feed.take({ type: 'said', piece });
    expect(shown).toEqual([]);
    paint();
    expect(shown.map(({ said }) => said)).toEqual(['hola a todos']);
    paint();
    expect(shown).toHaveLength(1);
    feed.take({ type: 'said', piece: '.' });
    paint();
    expect(shown.at(-1)?.said).toBe('hola a todos.');
  });

  it('puts each step in its place, and forgets what was only a note before one', () => {
    const feed = progressFeed(() => undefined);
    feed.take({ type: 'said', piece: 'Voy a leer' });
    feed.take({ type: 'unsaid' });
    feed.take({ type: 'step', id: 1, kind: 'read', state: 'running', detail: 'api' });
    feed.take({ type: 'step', id: 2, kind: 'change', state: 'running' });
    feed.take({ type: 'step', id: 1, kind: 'read', state: 'done' });
    feed.take({ type: 'usage', usage });
    expect(feed.end()).toEqual({
      said: '',
      usage,
      steps: [
        { id: 1, kind: 'read', state: 'done', detail: 'api' },
        { id: 2, kind: 'change', state: 'running' },
      ],
    });
  });

  it('shows nothing after its end', () => {
    const show = vi.fn();
    const feed = progressFeed(show);
    feed.take({ type: 'said', piece: 'a' });
    feed.end();
    feed.take({ type: 'said', piece: 'b' });
    paint();
    expect(show).not.toHaveBeenCalled();
    expect(feed.end().said).toBe('a');
  });
});
