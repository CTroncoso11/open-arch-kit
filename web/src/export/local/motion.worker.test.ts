// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MotionEncoder, startMotionWorker, UnsupportedVideoError, type FromWorker, type MotionWorkerScope, type ToWorker } from './motion.worker';

function pixels(width: number, height: number, seed: number): ArrayBuffer {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = (20 + seed * 17) & 0xff;
    data[i + 1] = 90;
    data[i + 2] = 200;
    data[i + 3] = 255;
  }
  return data.buffer;
}

function ascii(bytes: Uint8Array, length: number): string {
  return String.fromCharCode(...bytes.subarray(0, length));
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('MotionEncoder', () => {
  it('writes a GIF without VideoEncoder', async () => {
    vi.stubGlobal('VideoEncoder', undefined);
    const encoder = new MotionEncoder({ format: 'gif', fps: 20, frameCount: 2, transparent: false });
    await encoder.addFrame(2, 2, pixels(2, 2, 0));
    await encoder.addFrame(2, 2, pixels(2, 2, 1));

    const bytes = await encoder.finish();

    expect(ascii(bytes, 6)).toBe('GIF89a');
  });

  it('rejects WebM and MP4 with UnsupportedVideoError when VideoEncoder is missing', async () => {
    vi.stubGlobal('VideoEncoder', undefined);
    const webm = new MotionEncoder({ format: 'webm', fps: 20, frameCount: 1, transparent: false });
    await expect(webm.addFrame(2, 2, pixels(2, 2, 0))).rejects.toBeInstanceOf(UnsupportedVideoError);

    const mp4 = new MotionEncoder({ format: 'mp4', fps: 20, frameCount: 1, transparent: false });
    await expect(mp4.addFrame(2, 2, pixels(2, 2, 0))).rejects.toBeInstanceOf(UnsupportedVideoError);
  });

  it('rejects WebM and MP4 when the browser does not support their codec', async () => {
    const isConfigSupported = vi.fn(async () => ({ supported: false }));
    vi.stubGlobal('VideoEncoder', { isConfigSupported });

    const webm = new MotionEncoder({ format: 'webm', fps: 20, frameCount: 1, transparent: false });
    await expect(webm.addFrame(2, 2, pixels(2, 2, 0))).rejects.toBeInstanceOf(UnsupportedVideoError);
    expect(isConfigSupported).toHaveBeenCalledWith(expect.objectContaining({ codec: 'vp8' }));

    const mp4 = new MotionEncoder({ format: 'mp4', fps: 20, frameCount: 1, transparent: false });
    await expect(mp4.addFrame(2, 2, pixels(2, 2, 0))).rejects.toBeInstanceOf(UnsupportedVideoError);
    expect(isConfigSupported).toHaveBeenCalledWith(expect.objectContaining({ codec: 'avc1.42400a' }));
  });

  it('muxes still WebP frames into an animated WebP', async () => {
    const encoder = new MotionEncoder({ format: 'webp-animated', fps: 20, frameCount: 1, transparent: false });
    await encoder.addFrame(2, 2, stillWebp(2, 2).buffer);

    const bytes = await encoder.finish();

    expect(ascii(bytes, 4)).toBe('RIFF');
    expect(ascii(bytes.subarray(8, 12), 4)).toBe('WEBP');
    let foundAnmf = false;
    for (let i = 0; i <= bytes.length - 4; i++) {
      if (ascii(bytes.subarray(i, i + 4), 4) === 'ANMF') foundAnmf = true;
    }
    expect(foundAnmf).toBe(true);
  });

  it('encodes GIF frames as they arrive instead of keeping their buffers', async () => {
    const expectedEncoder = new MotionEncoder({ format: 'gif', fps: 20, frameCount: 1, transparent: false });
    await expectedEncoder.addFrame(2, 2, pixels(2, 2, 0));
    const expected = await expectedEncoder.finish();

    const bytes = pixels(2, 2, 0);
    const encoder = new MotionEncoder({ format: 'gif', fps: 20, frameCount: 1, transparent: false });
    await encoder.addFrame(2, 2, bytes);
    new Uint8Array(bytes).fill(0);

    expect(await encoder.finish()).toEqual(expected);
  });

  it('reads WebP frames as they arrive instead of keeping their buffers', async () => {
    const expectedEncoder = new MotionEncoder({ format: 'webp-animated', fps: 20, frameCount: 1, transparent: false });
    await expectedEncoder.addFrame(2, 2, stillWebp(2, 2).buffer);
    const expected = await expectedEncoder.finish();

    const webp = stillWebp(2, 2);
    const encoder = new MotionEncoder({ format: 'webp-animated', fps: 20, frameCount: 1, transparent: false });
    await encoder.addFrame(2, 2, webp.buffer);
    webp.fill(0);

    expect(await encoder.finish()).toEqual(expected);
  });

  it('repeats the edge of an odd WebM frame instead of stretching it, and probes the even size', async () => {
    const videoFrames: [unknown, unknown][] = [];
    class FakeVideoFrame {
      close = vi.fn();
      constructor(readonly source: unknown, readonly init: unknown) {
        videoFrames.push([source, init]);
      }
    }
    class FakeVideoEncoder {
      static isConfigSupported = vi.fn(async () => ({ supported: true }));
      encodeQueueSize = 0;
      configure = vi.fn();
      encode = vi.fn();
      flush = vi.fn(async () => undefined);
      close = vi.fn();
      constructor(readonly init: unknown) {}
      addEventListener = vi.fn();
      removeEventListener = vi.fn();
    }
    vi.stubGlobal('VideoFrame', FakeVideoFrame);
    vi.stubGlobal('VideoEncoder', FakeVideoEncoder);

    const encoder = new MotionEncoder({ format: 'webm', fps: 20, frameCount: 1, transparent: false });
    const [white, black] = [[255, 255, 255, 255], [0, 0, 0, 255]];
    await encoder.addFrame(3, 2, new Uint8Array([black, white, black, white, black, white].flat()).buffer);

    const pixels420 = new Uint8Array([16, 235, 16, 16, 235, 16, 235, 235, 128, 128, 128, 128]);
    expect(videoFrames).toEqual([[pixels420, expect.objectContaining({ format: 'I420', codedWidth: 4, codedHeight: 2 })]]);
    expect(FakeVideoEncoder.isConfigSupported).toHaveBeenCalledWith({ codec: 'vp8', width: 4, height: 2 });
    await encoder.finish();
  });

  it('treats a real WebM configuration refusal as unsupported video', async () => {
    class RefusingVideoEncoder {
      static isConfigSupported = vi.fn(async () => ({ supported: true }));
      encodeQueueSize = 0;
      encode = vi.fn();
      flush = vi.fn(async () => undefined);
      close = vi.fn();
      addEventListener = vi.fn();
      removeEventListener = vi.fn();
      configure(): void {
        throw new DOMException('Unsupported size', 'NotSupportedError');
      }
    }
    vi.stubGlobal('VideoEncoder', RefusingVideoEncoder);

    const encoder = new MotionEncoder({ format: 'webm', fps: 20, frameCount: 1, transparent: false });
    await expect(encoder.addFrame(3, 2, pixels(3, 2, 0))).rejects.toBeInstanceOf(UnsupportedVideoError);
  });

  it('probes MP4 at the real frame size', async () => {
    vi.stubGlobal('navigator', { vendor: 'Google Inc.', userAgent: 'Mozilla/5.0 Chrome/120.0.0.0' });
    const isConfigSupported = vi.fn(async (config: { codec: string; width: number; height: number }) => ({
      supported: config.codec === 'avc1.640016' && config.width === 640 && config.height === 360,
    }));
    vi.stubGlobal('VideoEncoder', { isConfigSupported });

    const encoder = new MotionEncoder({ format: 'mp4', fps: 20, frameCount: 1, transparent: false });
    await expect(encoder.addFrame(6364, 2786, new ArrayBuffer(4))).rejects.toBeInstanceOf(UnsupportedVideoError);
    expect(isConfigSupported).toHaveBeenCalledWith({ codec: 'avc1.64003c', width: 6364, height: 2786 });
  });
});

function stillWebp(width: number, height: number): Uint8Array<ArrayBuffer> {
  const chunk = (type: string, data: Uint8Array): Uint8Array => {
    const out = new Uint8Array(8 + data.length + (data.length % 2));
    for (let i = 0; i < 4; i++) out[i] = type.charCodeAt(i);
    new DataView(out.buffer).setUint32(4, data.length, true);
    out.set(data, 8);
    return out;
  };
  const vp8x = new Uint8Array(10);
  vp8x[4] = (width - 1) & 0xff;
  vp8x[7] = (height - 1) & 0xff;
  const vp8l = new Uint8Array(8);
  vp8l[0] = 0x2f;
  new DataView(vp8l.buffer).setUint32(1, ((width - 1) | ((height - 1) << 14)) >>> 0, true);
  const body = new Uint8Array([...'WEBP'.split('').map((c) => c.charCodeAt(0)), ...chunk('VP8X', vp8x), ...chunk('VP8L', vp8l)]);
  const riff = new Uint8Array(8);
  for (let i = 0; i < 4; i++) riff[i] = 'RIFF'.charCodeAt(i);
  new DataView(riff.buffer).setUint32(4, body.length, true);
  return new Uint8Array([...riff, ...body]);
}

describe('startMotionWorker', () => {
  it('answers frames in order and transfers the encoded bytes on end', async () => {
    const posted: FromWorker[] = [];
    const transfers: Array<Transferable[] | undefined> = [];
    const scope: MotionWorkerScope = {
      onmessage: null,
      postMessage(message, transfer) {
        posted.push(message);
        transfers.push(transfer);
      },
    };
    startMotionWorker(scope);
    const send = (data: ToWorker): void => scope.onmessage?.(new MessageEvent('message', { data }));

    send({ type: 'start', format: 'gif', fps: 20, frameCount: 1, transparent: false });
    send({ type: 'frame', index: 0, width: 2, height: 2, data: pixels(2, 2, 0) });
    send({ type: 'end' });

    await vi.waitFor(() => expect(posted.some((message) => message.type === 'done')).toBe(true));
    expect(posted).toContainEqual({ type: 'accepted', index: 0 });
    const done = posted.find((message) => message.type === 'done');
    if (!done || done.type !== 'done') throw new Error('done message missing');
    expect(done.bytes).toBeInstanceOf(ArrayBuffer);
    expect(ascii(new Uint8Array(done.bytes), 6)).toBe('GIF89a');
    expect(transfers.some((transfer) => transfer?.length === 1)).toBe(true);
  });

  it('sends videoUnsupported when the encoder cannot make the video', async () => {
    vi.stubGlobal('VideoEncoder', undefined);
    const posted: FromWorker[] = [];
    const scope: MotionWorkerScope = { onmessage: null, postMessage: (message) => posted.push(message) };
    startMotionWorker(scope);
    const send = (data: ToWorker): void => scope.onmessage?.(new MessageEvent('message', { data }));

    send({ type: 'start', format: 'mp4', fps: 20, frameCount: 1, transparent: false });
    send({ type: 'frame', index: 0, width: 2, height: 2, data: pixels(2, 2, 0) });

    await vi.waitFor(() => expect(posted.some((message) => message.type === 'failed')).toBe(true));
    expect(posted).toContainEqual({ type: 'failed', code: 'videoUnsupported' });
  });
});
