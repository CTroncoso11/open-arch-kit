// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  supportsMp4: vi.fn(async () => true),
  createMp4Encoder: vi.fn(async () => ({
    add: vi.fn(async () => {
      throw new Error(
        'This specific encoder configuration (avc1.64003c, 6364x2786, hardware acceleration: no-preference) is not supported in this environment.',
      );
    }),
    finish: vi.fn(async () => new Uint8Array()),
  })),
}));

vi.mock('./mp4', () => mocks);

import { MotionEncoder, startMotionWorker, UnsupportedVideoError, type FromWorker, type MotionWorkerScope, type ToWorker } from './motion.worker';

function pixels(width: number, height: number): ArrayBuffer {
  return new Uint8Array(width * height * 4).fill(255).buffer;
}

describe('MP4 encoder configuration refusal', () => {
  it('treats a real encoder configuration rejection as unsupported video', async () => {
    const encoder = new MotionEncoder({ format: 'mp4', fps: 20, frameCount: 1, transparent: false });
    await expect(encoder.addFrame(3, 2, pixels(3, 2))).rejects.toBeInstanceOf(UnsupportedVideoError);
    expect(mocks.createMp4Encoder).toHaveBeenCalledTimes(1);
  });

  it('reports the rejection to the page as videoUnsupported', async () => {
    const posted: FromWorker[] = [];
    const scope: MotionWorkerScope = { onmessage: null, postMessage: (message) => posted.push(message) };
    startMotionWorker(scope);
    const send = (data: ToWorker): void => scope.onmessage?.(new MessageEvent('message', { data }));

    send({ type: 'start', format: 'mp4', fps: 20, frameCount: 1, transparent: false });
    send({ type: 'frame', index: 0, width: 3, height: 2, data: pixels(3, 2) });

    await vi.waitFor(() => expect(posted.some((message) => message.type === 'failed')).toBe(true));
    expect(posted).toContainEqual({ type: 'failed', code: 'videoUnsupported' });
  });
});
