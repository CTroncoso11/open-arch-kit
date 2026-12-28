// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

const calls = vi.hoisted(() => ({
  canvases: [] as Array<{ width: number; height: number }>,
  images: [] as Array<{ width: number; height: number; x: number; y: number }>,
}));

vi.mock('mediabunny', () => {
  class FakeBufferTarget {
    buffer = new ArrayBuffer(4);
  }
  class FakeMp4OutputFormat {}
  class FakeQuality {
    constructor(readonly level: string) {}
  }
  class FakeCanvasSource {
    constructor(readonly canvas: unknown, readonly options: unknown) {}
    async add(): Promise<void> {}
  }
  class FakeOutput {
    constructor(readonly options: unknown) {}
    addVideoTrack(): void {}
    async start(): Promise<void> {}
    async finalize(): Promise<void> {}
  }
  return {
    BufferTarget: FakeBufferTarget,
    Mp4OutputFormat: FakeMp4OutputFormat,
    Output: FakeOutput,
    CanvasSource: FakeCanvasSource,
    Quality: FakeQuality,
  };
});

import { createMp4Encoder } from './mp4';

afterEach(() => {
  calls.canvases = [];
  calls.images = [];
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('createMp4Encoder', () => {
  it('crops odd frames to even instead of leaving an unwritten edge', async () => {
    class FakeCanvas {
      constructor(readonly width: number, readonly height: number) {
        calls.canvases.push({ width, height });
      }
      getContext(): unknown {
        return {
          createImageData: (width: number, height: number): ImageData => ({
            width,
            height,
            colorSpace: 'srgb',
            data: new Uint8ClampedArray(width * height * 4),
          }),
          putImageData: (image: ImageData, x: number, y: number): void => {
            calls.images.push({ width: image.width, height: image.height, x, y });
          },
        };
      }
    }
    vi.stubGlobal('OffscreenCanvas', FakeCanvas);
    const writer = await createMp4Encoder(20);
    await writer.add(5, 4, new ArrayBuffer(5 * 4 * 4));

    expect(calls.canvases).toEqual([{ width: 4, height: 4 }]);
    expect(calls.images).toEqual([{ width: 5, height: 4, x: 0, y: 0 }]);
  });
});
