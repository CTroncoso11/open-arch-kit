import { describe, expect, it, vi } from 'vitest';
import { JobQueue } from './queue';

const noop = (): void => undefined;

describe('JobQueue', () => {
  it('takes the highest priority first and the oldest among equals', () => {
    const queue = new JobQueue<string>();
    queue.add({ value: 'low', priority: 1, onDropped: noop });
    queue.add({ value: 'high-old', priority: 3, onDropped: noop });
    queue.add({ value: 'mid', priority: 2, onDropped: noop });
    queue.add({ value: 'high-new', priority: 3, onDropped: noop });
    expect(queue.size).toBe(4);
    expect(queue.take()).toBe('high-old');
    expect(queue.take()).toBe('high-new');
    expect(queue.take()).toBe('mid');
    expect(queue.take()).toBe('low');
    expect(queue.take()).toBeUndefined();
    expect(queue.size).toBe(0);
  });

  it('replaces a waiting job with the same key and does not keep its older place', () => {
    const queue = new JobQueue<string>();
    const dropped: string[] = [];
    queue.add({ value: 'old', priority: 1, key: 'canvas', onDropped: (why) => dropped.push(why) });
    queue.add({ value: 'other', priority: 1, onDropped: noop });
    queue.add({ value: 'new', priority: 1, key: 'canvas', onDropped: noop });
    expect(dropped).toEqual(['replaced']);
    expect(queue.size).toBe(2);
    expect(queue.take()).toBe('other');
    expect(queue.take()).toBe('new');
  });

  it('tells whether a key is waiting and forgets it once taken', () => {
    const queue = new JobQueue<string>();
    queue.add({ value: 'x', priority: 1, key: 'canvas', onDropped: noop });
    expect(queue.has('canvas')).toBe(true);
    expect(queue.has('other')).toBe(false);
    expect(queue.take()).toBe('x');
    expect(queue.has('canvas')).toBe(false);
  });

  it('uses the priority of the replacement', () => {
    const queue = new JobQueue<string>();
    queue.add({ value: 'old', priority: 1, key: 'canvas', onDropped: noop });
    queue.add({ value: 'other', priority: 2, onDropped: noop });
    queue.add({ value: 'new', priority: 3, key: 'canvas', onDropped: noop });
    expect(queue.take()).toBe('new');
    expect(queue.take()).toBe('other');
  });

  it('removes an aborted job at once and reports it', () => {
    const queue = new JobQueue<string>();
    const controller = new AbortController();
    const dropped: string[] = [];
    queue.add({ value: 'first', priority: 1, onDropped: noop });
    queue.add({ value: 'second', priority: 1, signal: controller.signal, onDropped: (why) => dropped.push(why) });
    expect(queue.size).toBe(2);
    controller.abort();
    expect(dropped).toEqual(['aborted']);
    expect(queue.size).toBe(1);
    expect(queue.take()).toBe('first');
    expect(queue.take()).toBeUndefined();
  });

  it('does not queue a job whose signal is already aborted', () => {
    const queue = new JobQueue<string>();
    const controller = new AbortController();
    controller.abort();
    const onDropped = vi.fn();
    queue.add({ value: 'x', priority: 1, signal: controller.signal, onDropped });
    expect(onDropped).toHaveBeenCalledTimes(1);
    expect(onDropped).toHaveBeenCalledWith('aborted');
    expect(queue.size).toBe(0);
    expect(queue.take()).toBeUndefined();
  });

  it('stops listening to the signal once a job is taken', () => {
    const queue = new JobQueue<string>();
    const controller = new AbortController();
    const onDropped = vi.fn();
    queue.add({ value: 'x', priority: 1, signal: controller.signal, onDropped });
    expect(queue.take()).toBe('x');
    controller.abort();
    expect(onDropped).not.toHaveBeenCalled();
  });

  it('stops listening to the signal of a replaced job', () => {
    const queue = new JobQueue<string>();
    const oldController = new AbortController();
    const oldDropped = vi.fn();
    const newDropped = vi.fn();
    queue.add({ value: 'old', priority: 1, key: 'canvas', signal: oldController.signal, onDropped: oldDropped });
    queue.add({ value: 'new', priority: 1, key: 'canvas', onDropped: newDropped });
    expect(oldDropped).toHaveBeenCalledTimes(1);
    expect(oldDropped).toHaveBeenCalledWith('replaced');
    oldController.abort();
    expect(oldDropped).toHaveBeenCalledTimes(1);
    expect(newDropped).not.toHaveBeenCalled();
    expect(queue.size).toBe(1);
    expect(queue.take()).toBe('new');
  });

  it.each([['live', 'canvas'], ['canvas', 'live']])('keeps a waiting %s job when a %s one of the same file comes, in the order they came', (one, two) => {
    const queue = new JobQueue<string>();
    const onDropped = vi.fn();
    queue.add({ value: one, priority: 3, key: `${one} a.oak`, onDropped });
    queue.add({ value: two, priority: 3, key: `${two} a.oak`, onDropped });
    expect([queue.take(), queue.take()]).toEqual([one, two]);
    expect(onDropped).not.toHaveBeenCalled();
  });
});
