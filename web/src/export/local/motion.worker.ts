import { createGif, type GifWriter } from '../../../../src/motion-encode/gif.ts';
import type { ScenePlay } from 'oak-format/engine/motion-encode/loop.js';
import { muxWebm, type VideoChunk } from '../../../../src/motion-encode/webm.ts';
import { I420_FRAME, i420Of } from '../../../../src/motion-encode/yuv.ts';
import { createWebp, type WebpWriter } from '../../../../src/motion-encode/webp.ts';
import { createMp4Encoder, supportsMp4, type Mp4Writer } from './mp4';

export type MotionFormat = 'gif' | 'webp-animated' | 'webm' | 'mp4';

export interface MotionStart extends ScenePlay {
  format: MotionFormat;
  fps: number;
  frameCount: number;
  transparent: boolean;
}

export type ToWorker =
  | ({ type: 'start' } & MotionStart)
  | { type: 'frame'; index: number; width: number; height: number; data: ArrayBuffer }
  | { type: 'end' };

export type FromWorker =
  | { type: 'accepted'; index: number }
  | { type: 'done'; bytes: ArrayBuffer }
  | { type: 'failed'; code?: 'videoUnsupported'; message?: string };

export interface MotionWorkerScope {
  onmessage: ((event: MessageEvent<ToWorker>) => void) | null;
  postMessage(message: FromWorker, transfer?: Transferable[]): void;
}

export class UnsupportedVideoError extends Error {}

interface WebmState {
  width: number;
  height: number;
  encoder: VideoEncoder;
  chunks: VideoChunk[];
  failure: Error | undefined;
}

const VIDEO_BITRATE = 6_000_000;
const MAX_ENCODER_QUEUE = 4;

function errorName(err: unknown): string {
  return typeof err === 'object' && err !== null && 'name' in err && typeof err.name === 'string' ? err.name : '';
}

function errorMessage(err: unknown): string {
  return typeof err === 'object' && err !== null && 'message' in err && typeof err.message === 'string' ? err.message : '';
}

function isEncoderRefusal(err: unknown): boolean {
  const name = errorName(err);
  if (name === 'NotSupportedError' || name === 'RangeError') return true;
  return /not supported|unsupported|dimensions?|too (?:large|big)|size|exceed|alloc|empty/i.test(errorMessage(err));
}

function throwVideoError(err: Error): never {
  if (isEncoderRefusal(err)) throw new UnsupportedVideoError();
  throw err;
}

function waitForEncoder(encoder: VideoEncoder): Promise<void> {
  if (encoder.encodeQueueSize <= MAX_ENCODER_QUEUE || typeof encoder.addEventListener !== 'function') return Promise.resolve();
  return new Promise((resolve) => {
    const check = (): void => {
      if (encoder.encodeQueueSize > MAX_ENCODER_QUEUE) return;
      encoder.removeEventListener('dequeue', check);
      resolve();
    };
    encoder.addEventListener('dequeue', check);
    check();
  });
}

/** Encodes frames of one export: GIF, animated WebP muxing, or video through WebCodecs. */
export class MotionEncoder {
  private readonly config: MotionStart;
  private width = 0;
  private height = 0;
  private count = 0;
  private readonly gif: GifWriter | undefined;
  private readonly webp: WebpWriter | undefined;
  private webm: WebmState | undefined;
  private mp4: Mp4Writer | undefined;

  constructor(config: MotionStart) {
    this.config = config;
    this.gif = config.format === 'gif' ? createGif(config) : undefined;
    this.webp = config.format === 'webp-animated' ? createWebp(config) : undefined;
  }

  private async startWebm(): Promise<void> {
    if (typeof VideoEncoder === 'undefined') throw new UnsupportedVideoError();
    const width = this.width + (this.width % 2);
    const height = this.height + (this.height % 2);
    let supported = false;
    try {
      supported = (await VideoEncoder.isConfigSupported({ codec: 'vp8', width, height })).supported === true;
    } catch {
      supported = false;
    }
    if (!supported) throw new UnsupportedVideoError();
    try {
      const chunks: VideoChunk[] = [];
      const state: WebmState = {
        width,
        height,
        encoder: new VideoEncoder({
          output: (chunk) => {
            const data = new Uint8Array(chunk.byteLength);
            chunk.copyTo(data);
            chunks.push({ data, timestamp: chunk.timestamp, key: chunk.type === 'key' });
          },
          error: (err) => {
            state.failure = err;
          },
        }),
        chunks,
        failure: undefined,
      };
      state.encoder.configure({
        codec: 'vp8',
        width,
        height,
        bitrate: VIDEO_BITRATE,
        framerate: this.config.fps,
      });
      this.webm = state;
    } catch (err) {
      if (err instanceof UnsupportedVideoError) throw err;
      if (isEncoderRefusal(err)) throw new UnsupportedVideoError();
      throw err;
    }
  }

  private async addWebmFrame(data: ArrayBuffer): Promise<void> {
    if (!this.webm) await this.startWebm();
    const state = this.webm;
    if (!state) throw new Error('the video encoder is not ready');
    if (state.failure) throwVideoError(state.failure);
    const duration = Math.round(1_000_000 / this.config.fps);
    const frame = new VideoFrame(i420Of(new Uint8Array(data), this.width, this.height), {
      ...I420_FRAME,
      codedWidth: state.width,
      codedHeight: state.height,
      timestamp: Math.round((this.count * 1_000_000) / this.config.fps),
      duration,
    });
    try {
      state.encoder.encode(frame, { keyFrame: this.count % Math.max(1, Math.round(this.config.fps)) === 0 });
    } catch (err) {
      if (err instanceof UnsupportedVideoError) throw err;
      if (isEncoderRefusal(err)) throw new UnsupportedVideoError();
      throw err;
    } finally {
      frame.close();
    }
    if (state.failure) throwVideoError(state.failure);
    await waitForEncoder(state.encoder);
  }

  private async finishWebm(): Promise<Uint8Array> {
    const state = this.webm;
    if (!state) throw new Error('the WebM has no frames');
    if (state.failure) throwVideoError(state.failure);
    try {
      await state.encoder.flush();
    } catch (err) {
      if (isEncoderRefusal(err)) throw new UnsupportedVideoError();
      throw err;
    } finally {
      if (state.encoder.state !== 'closed') state.encoder.close();
    }
    if (state.failure) throwVideoError(state.failure);
    return muxWebm(state.chunks, state.width, state.height, (this.count * 1000) / this.config.fps);
  }

  private async addMp4Frame(data: ArrayBuffer): Promise<void> {
    const first = !this.mp4;
    try {
      if (!this.mp4) {
        if (!(await supportsMp4(this.width, this.height))) throw new UnsupportedVideoError();
        this.mp4 = await createMp4Encoder(this.config.fps);
      }
      await this.mp4.add(this.width, this.height, data);
    } catch (err) {
      if (err instanceof UnsupportedVideoError) throw err;
      if (first && isEncoderRefusal(err)) {
        this.mp4 = undefined;
        throw new UnsupportedVideoError();
      }
      throw err;
    }
  }

  async addFrame(width: number, height: number, data: ArrayBuffer): Promise<void> {
    if (this.count === 0) {
      this.width = width;
      this.height = height;
    } else if (width !== this.width || height !== this.height) {
      throw new Error('the video frame size changed');
    }
    const format = this.config.format;
    if (format === 'gif') {
      if (!this.gif) throw new Error('the GIF encoder is not ready');
      this.gif.add({ width, height, data: new Uint8Array(data) });
    } else if (format === 'webp-animated') {
      if (!this.webp) throw new Error('the WebP encoder is not ready');
      this.webp.add(new Uint8Array(data));
    } else if (format === 'webm') await this.addWebmFrame(data);
    else await this.addMp4Frame(data);
    this.count++;
  }

  async finish(): Promise<Uint8Array> {
    if (this.count === 0) throw new Error('there are no frames to encode');
    const format = this.config.format;
    if (format === 'gif') {
      if (!this.gif) throw new Error('the GIF encoder is not ready');
      return this.gif.finish();
    }
    if (format === 'webp-animated') {
      if (!this.webp) throw new Error('the WebP encoder is not ready');
      return this.webp.finish();
    }
    if (format === 'webm') return this.finishWebm();
    if (!this.mp4) throw new Error('the MP4 has no frames');
    return this.mp4.finish();
  }
}

function exactBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = bytes.buffer;
  if (buffer instanceof ArrayBuffer && bytes.byteOffset === 0 && bytes.byteLength === buffer.byteLength) return buffer;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

/** Receives start, frames and end in order and answers each message once. */
export function startMotionWorker(scope: MotionWorkerScope): void {
  let encoder: MotionEncoder | undefined;
  let chain: Promise<void> = Promise.resolve();
  const sendFailed = (err: unknown): void => {
    if (err instanceof UnsupportedVideoError) scope.postMessage({ type: 'failed', code: 'videoUnsupported' });
    else scope.postMessage({ type: 'failed', ...(err instanceof Error ? { message: err.message } : {}) });
  };
  scope.onmessage = (event) => {
    const message = event.data;
    if (message.type === 'start') {
      encoder = new MotionEncoder({
        format: message.format,
        fps: message.fps,
        frameCount: message.frameCount,
        transparent: message.transparent,
      });
      return;
    }
    if (message.type === 'frame') {
      chain = chain
        .then(async () => {
          if (!encoder) throw new Error('the encoder has not started');
          await encoder.addFrame(message.width, message.height, message.data);
          scope.postMessage({ type: 'accepted', index: message.index });
        })
        .catch(sendFailed);
      return;
    }
    chain = chain
      .then(async () => {
        if (!encoder) throw new Error('the encoder has not started');
        const bytes = await encoder.finish();
        const buffer = exactBuffer(bytes);
        scope.postMessage({ type: 'done', bytes: buffer }, [buffer]);
      })
      .catch(sendFailed);
  };
}

const workerGlobal = globalThis as Partial<MotionWorkerScope> & { document?: unknown };
if (workerGlobal.document === undefined && typeof workerGlobal.postMessage === 'function') {
  startMotionWorker(globalThis as typeof globalThis & MotionWorkerScope);
}
