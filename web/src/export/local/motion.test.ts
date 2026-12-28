// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import { frames } from './frames';
import { exportMotion } from './motion';
import type { FromWorker, ToWorker } from './motion.worker';

vi.mock('./frames', () => ({ frames: vi.fn() }));

function frame(width = 2, height = 2, seed = 1): ImageData {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i++) data[i] = (i + seed) & 0xff;
  return { width, height, colorSpace: 'srgb', data };
}

function source(count: number, onClose?: () => void, onYield?: (index: number) => void): void {
  let index = 0;
  vi.mocked(frames).mockImplementation(async function* () {
    try {
      for (let i = 0; i < count; i++) {
        onYield?.(index);
        index++;
        yield frame(2, 2, i);
      }
    } finally {
      onClose?.();
    }
  });
}

type Handler = (worker: FakeWorker, message: ToWorker) => void;

class FakeWorker {
  static instances: FakeWorker[] = [];
  static handler: Handler = (worker, message) => {
    if (message.type === 'frame') worker.reply({ type: 'accepted', index: message.index });
    else if (message.type === 'end') worker.reply({ type: 'done', bytes: new ArrayBuffer(6) });
  };
  onmessage: ((event: MessageEvent<FromWorker>) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  terminated = false;
  messages: ToWorker[] = [];
  constructor(readonly url: URL, readonly options?: WorkerOptions) {
    FakeWorker.instances.push(this);
  }
  postMessage(message: ToWorker): void {
    this.messages.push(message);
    queueMicrotask(() => {
      if (!this.terminated) FakeWorker.handler(this, message);
    });
  }
  terminate(): void {
    this.terminated = true;
  }
  reply(message: FromWorker): void {
    this.onmessage?.(new MessageEvent('message', { data: message }));
  }
}

const originalToBlob = HTMLCanvasElement.prototype.toBlob;
const originalGetContext = HTMLCanvasElement.prototype.getContext;

beforeEach(() => {
  FakeWorker.instances = [];
  FakeWorker.handler = (worker, message) => {
    if (message.type === 'frame') worker.reply({ type: 'accepted', index: message.index });
    else if (message.type === 'end') worker.reply({ type: 'done', bytes: new ArrayBuffer(6) });
  };
  vi.mocked(frames).mockReset();
  vi.stubGlobal('Worker', FakeWorker);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Object.defineProperty(HTMLCanvasElement.prototype, 'toBlob', { configurable: true, value: originalToBlob });
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { configurable: true, value: originalGetContext });
});

describe('exportMotion', () => {
  it('reports progress from 0 to 1, streams frames to the worker and terminates it', async () => {
    source(4);
    const progress: number[] = [];

    const blob = await exportMotion('gif', '<html></html>', 0, {
      scale: 1,
      transparent: false,
      onProgress: (share) => progress.push(share),
    });

    expect(blob.type).toBe('image/gif');
    expect(blob.size).toBe(6);
    expect(progress[0]).toBe(0);
    expect(progress.at(-1)).toBe(1);
    expect(progress.length).toBeGreaterThan(2);
    for (let i = 1; i < progress.length; i++) expect(progress[i] ?? 0).toBeGreaterThanOrEqual(progress[i - 1] ?? 0);
    const worker = FakeWorker.instances[0];
    expect(worker).toBeDefined();
    expect(worker?.terminated).toBe(true);
    expect(worker?.messages.map((message) => message.type)).toEqual(['start', 'frame', 'frame', 'frame', 'frame', 'end']);
    const start = worker?.messages[0];
    expect(start).toMatchObject({ type: 'start', format: 'gif', fps: 20, frameCount: 40, transparent: false });
  });

  it('says that there is a new version when the worker file is gone', async () => {
    source(4);
    FakeWorker.handler = (worker) => worker.onerror?.(new ErrorEvent('error'));
    await expect(exportMotion('gif', '<html></html>', 0, { scale: 1, transparent: false })).rejects.toThrow(panelTexts().preview.newVersion);
    expect(FakeWorker.instances[0]?.terminated).toBe(true);
  });

  it('uses the loop length for the frame count', async () => {
    source(400);
    const progress: number[] = [];

    await exportMotion('gif', '<html></html>', 20_000, {
      scale: 1,
      transparent: false,
      onProgress: (share) => progress.push(share),
    });

    const framesSent = FakeWorker.instances[0]?.messages.filter((message) => message.type === 'frame').length;
    expect(framesSent).toBe(400);
    expect(progress.at(-1)).toBe(1);
  });

  it('announces the frame of the end of a scene that plays one time', async () => {
    source(3);
    await exportMotion('gif', '<html></html>', 1000, { scale: 1, transparent: false, scene: true, once: true });
    expect(FakeWorker.instances[0]?.messages[0]).toMatchObject({ fps: 20, frameCount: 21, scene: true, once: true });
  });

  it('cancels the frames, terminates the worker and rejects with AbortError', async () => {
    const abort = new AbortController();
    let closed = false;
    let yielded = 0;
    source(100, () => {
      closed = true;
    }, () => {
      yielded++;
    });
    FakeWorker.handler = (_worker, message) => {
      if (message.type === 'frame') abort.abort();
    };

    await expect(exportMotion('gif', '<html></html>', 0, { scale: 1, transparent: false, signal: abort.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(closed).toBe(true);
    expect(yielded).toBeLessThan(100);
    expect(FakeWorker.instances[0]?.terminated).toBe(true);
  });

  it('rejects before starting when the signal is already aborted', async () => {
    source(2);
    const abort = new AbortController();
    abort.abort();

    await expect(exportMotion('gif', '<html></html>', 0, { scale: 1, transparent: false, signal: abort.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(FakeWorker.instances).toHaveLength(0);
    expect(frames).not.toHaveBeenCalled();
  });

  it('waits for the worker to accept each frame before sending the next', async () => {
    source(2);
    const pending: Array<() => void> = [];
    FakeWorker.handler = (worker, message) => {
      if (message.type === 'frame') pending.push(() => worker.reply({ type: 'accepted', index: message.index }));
      else if (message.type === 'end') worker.reply({ type: 'done', bytes: new ArrayBuffer(6) });
    };

    const result = exportMotion('gif', '<html></html>', 0, { scale: 1, transparent: false });
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    const worker = FakeWorker.instances[0];
    expect(worker?.messages.filter((message) => message.type === 'frame')).toHaveLength(1);

    pending.shift()?.();
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    expect(worker?.messages.filter((message) => message.type === 'frame')).toHaveLength(2);

    pending.shift()?.();
    await result;
  });

  it('translates a worker unsupported-video failure to the interface language', async () => {
    source(1);
    FakeWorker.handler = (worker, message) => {
      if (message.type === 'frame') worker.reply({ type: 'failed', code: 'videoUnsupported' });
    };

    await expect(exportMotion('webm', '<html></html>', 0, { scale: 1, transparent: false })).rejects.toThrow(panelTexts().export.videoUnsupported);
    expect(FakeWorker.instances[0]?.terminated).toBe(true);
  });

  it('rejects animated WebP when the canvas cannot write image/webp', async () => {
    source(1);
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      configurable: true,
      value(this: HTMLCanvasElement, type: string) {
        if (type !== '2d') return null;
        return { putImageData: vi.fn() };
      },
    });
    Object.defineProperty(HTMLCanvasElement.prototype, 'toBlob', {
      configurable: true,
      value(this: HTMLCanvasElement, callback: (blob: Blob | null) => void) {
        callback(new Blob(['x'], { type: 'image/png' }));
      },
    });

    await expect(exportMotion('webp-animated', '<html></html>', 0, { scale: 1, transparent: false })).rejects.toThrow(
      panelTexts().export.webpUnsupported,
    );
    expect(FakeWorker.instances[0]?.terminated).toBe(true);
  });
});
