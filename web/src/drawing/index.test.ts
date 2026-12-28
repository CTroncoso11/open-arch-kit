import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FromWorker, ToWorker } from './protocol';

vi.mock('virtual:panel-data', () => ({ DATA_BASE: '/data/test' }));

class FakeWorker {
  onmessage: ((event: MessageEvent<FromWorker>) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessageerror: (() => void) | null = null;
  readonly posted: ToWorker[] = [];
  terminated = false;

  constructor(record: FakeWorker[]) {
    record.push(this);
  }

  postMessage(message: ToWorker): void {
    this.posted.push(message);
    if (message.type === 'init') this.receive({ type: 'ready' });
  }

  terminate(): void {
    this.terminated = true;
  }

  receive(data: FromWorker): void {
    const event = { data } as MessageEvent<FromWorker>;
    this.onmessage?.(event);
  }
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('drawing index', () => {
  it('does not start a worker when imported under vitest', async () => {
    const created = vi.fn();
    vi.stubGlobal('Worker', created);
    const { drawing } = await import('./index');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(created).not.toHaveBeenCalled();
    expect(typeof drawing.preview).toBe('function');
    expect(typeof drawing.convert).toBe('function');
    expect(typeof drawing.sheet).toBe('function');
  });

  it('runs the work after the first animation frame and the following timeout', async () => {
    vi.useFakeTimers();
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    });
    const { afterFirstPaint } = await import('./index');
    const work = vi.fn();
    afterFirstPaint(work);
    expect(frames).toHaveLength(1);
    expect(work).not.toHaveBeenCalled();
    frames[0]?.(0);
    expect(work).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(0);
    expect(work).toHaveBeenCalledTimes(1);
  });

  it('runs the work in a timeout when there is no animation frame', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', undefined);
    const { afterFirstPaint } = await import('./index');
    const work = vi.fn();
    afterFirstPaint(work);
    expect(work).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(0);
    expect(work).toHaveBeenCalledTimes(1);
  });

  it('starts the worker after the first paint outside tests', async () => {
    vi.useFakeTimers();
    vi.stubEnv('MODE', 'production');
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    });
    const workers: FakeWorker[] = [];
    const created = vi.fn();
    const instance = function FakeWorkerConstructor(): FakeWorker {
      created();
      return new FakeWorker(workers);
    };
    vi.stubGlobal('Worker', instance);
    await import('./index');
    expect(created).not.toHaveBeenCalled();
    frames[0]?.(0);
    await vi.advanceTimersByTimeAsync(0);
    expect(created).toHaveBeenCalledTimes(1);
    expect(workers[0]?.posted[0]).toMatchObject({ type: 'init' });
  });

  it('refuses file references in shared documents and fetches them in the local panel', async () => {
    const workers: FakeWorker[] = [];
    const instance = function FakeWorkerConstructor(): FakeWorker {
      return new FakeWorker(workers);
    };
    vi.stubGlobal('Worker', instance);
    vi.resetModules();
    const { useMode } = await import('../sync/mode');
    const { drawing } = await import('./index');

    useMode.setState({ mode: 'cloud', google: false, guestDays: 7 });
    const cloudPromise = drawing.preview('pages.json', '{}', 'one');
    const cloudWorker = workers[0];
    if (!cloudWorker) throw new Error('No worker');
    const cloudJob = cloudWorker.posted.find((message) => message.type === 'job');
    expect(cloudJob?.job).toMatchObject({ kind: 'preview', file: 'pages.json', page: 'one', fileRefs: 'refuse' });
    if (!cloudJob || cloudJob.type !== 'job') throw new Error('No cloud job');
    cloudWorker.receive({ type: 'done', id: cloudJob.id, result: { kind: 'preview', html: '<svg/>', meta: { kind: 'flow', nodes: 0, edges: 0, width: 1, height: 1 }, problems: [] } });
    await cloudPromise;

    useMode.setState({ mode: 'files' });
    const localPromise = drawing.preview('pages.json', '{}', 'one');
    const localJob = cloudWorker.posted.filter((message) => message.type === 'job')[1];
    expect(localJob?.job).toMatchObject({ kind: 'preview', file: 'pages.json', page: 'one', fileRefs: 'fetch' });
    if (!localJob || localJob.type !== 'job') throw new Error('No local job');
    cloudWorker.receive({ type: 'done', id: localJob.id, result: { kind: 'preview', html: '<svg/>', meta: { kind: 'flow', nodes: 0, edges: 0, width: 1, height: 1 }, problems: [] } });
    await localPromise;
  });
});
