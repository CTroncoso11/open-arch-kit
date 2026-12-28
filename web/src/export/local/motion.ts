import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import { frameLoop, frameTimes, type ScenePlay } from 'oak-format/engine/motion-encode/loop.js';
import { frames } from './frames';
import type { FromWorker, MotionFormat, ToWorker } from './motion.worker';

export interface MotionOptions extends ScenePlay {
  scale: 1 | 2 | 3;
  transparent: boolean;
  onProgress?: (share: number) => void;
  signal?: AbortSignal;
}

const MIME: Record<MotionFormat, string> = {
  gif: 'image/gif',
  'webp-animated': 'image/webp',
  webm: 'video/webm',
  mp4: 'video/mp4',
};

function abortError(): Error {
  return new DOMException('The operation was aborted.', 'AbortError');
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw abortError();
}

function exactBuffer(bytes: Uint8ClampedArray | Uint8Array): ArrayBuffer {
  const buffer = bytes.buffer;
  if (buffer instanceof ArrayBuffer && bytes.byteOffset === 0 && bytes.byteLength === buffer.byteLength) return buffer;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function failureText(message: Extract<FromWorker, { type: 'failed' }>): string {
  if (message.code === 'videoUnsupported') return panelTexts().export.videoUnsupported;
  return panelTexts().export.motionFailed;
}

async function webpFrame(image: ImageData): Promise<ArrayBuffer> {
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error(panelTexts().export.webpUnsupported);
    ctx.putImageData(image, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 1));
    if (!blob || blob.type !== 'image/webp') throw new Error(panelTexts().export.webpUnsupported);
    return await blob.arrayBuffer();
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

async function framePayload(format: MotionFormat, image: ImageData): Promise<{ width: number; height: number; data: ArrayBuffer }> {
  if (format === 'webp-animated') {
    return { width: image.width, height: image.height, data: await webpFrame(image) };
  }
  return { width: image.width, height: image.height, data: exactBuffer(image.data) };
}

function stopper(): { promise: Promise<never>; stop(err: unknown): void } {
  let reject!: (err: unknown) => void;
  const promise = new Promise<never>((_resolve, rejectPromise) => {
    reject = rejectPromise;
  });
  promise.catch(() => undefined);
  return { promise, stop: reject };
}

/** Exports the sheet's CSS animation as an animated GIF, WebP, WebM or MP4; frames are captured in the page and encoded in a worker. */
export async function exportMotion(
  format: MotionFormat,
  html: string,
  loopMs: number,
  options: MotionOptions,
): Promise<Blob> {
  throwIfAborted(options.signal);
  const loop = frameLoop(loopMs, options);
  const frameCount = frameTimes(loop).length;
  const transparent = format === 'webm' || format === 'mp4' ? false : options.transparent;
  const worker = new Worker(new URL('./motion.worker.ts', import.meta.url), { type: 'module' });
  const incoming: FromWorker[] = [];
  let waiter: ((message: FromWorker) => void) | undefined;
  const stopped = stopper();
  let lastProgress = -1;
  const report = (share: number): void => {
    const clamped = Math.max(0, Math.min(1, share));
    if (clamped <= lastProgress) return;
    lastProgress = clamped;
    options.onProgress?.(clamped);
  };
  const abort = (): void => stopped.stop(abortError());
  let answered = false;
  const onMessage = (event: MessageEvent<FromWorker>): void => {
    answered = true;
    if (waiter) {
      const resolve = waiter;
      waiter = undefined;
      resolve(event.data);
    } else {
      incoming.push(event.data);
    }
  };
  // An error event without a message before the first answer: the worker file is gone, replaced by a new release.
  const onError = (event: ErrorEvent): void =>
    stopped.stop(new Error(event.message || (answered ? panelTexts().export.motionFailed : panelTexts().preview.newVersion)));
  const onMessageError = (): void => stopped.stop(new Error(panelTexts().export.motionFailed));
  worker.onmessage = onMessage;
  worker.onerror = onError;
  worker.onmessageerror = onMessageError;
  options.signal?.addEventListener('abort', abort, { once: true });
  const next = (): Promise<FromWorker> => {
    const queued = incoming.shift();
    if (queued) return Promise.resolve(queued);
    return new Promise<FromWorker>((resolve) => {
      waiter = resolve;
    });
  };
  const send = (message: ToWorker, transfer?: Transferable[]): void => worker.postMessage(message, transfer ?? []);
  const source = frames(html, loop, { scale: options.scale, transparent }, options.signal);
  try {
    report(0);
    send({ type: 'start', format, fps: loop.fps, frameCount, transparent, ...(options.scene ? { scene: true } : {}), ...(options.once ? { once: true } : {}) });
    let index = 0;
    for await (const image of source) {
      throwIfAborted(options.signal);
      const payload = await framePayload(format, image);
      throwIfAborted(options.signal);
      send({ type: 'frame', index, width: payload.width, height: payload.height, data: payload.data }, [payload.data]);
      const reply = await Promise.race([next(), stopped.promise]);
      if (reply.type === 'failed') throw new Error(failureText(reply));
      if (reply.type !== 'accepted' || reply.index !== index) throw new Error(panelTexts().export.motionFailed);
      index++;
      report(Math.min(0.9, (index / frameCount) * 0.9));
    }
    send({ type: 'end' });
    const reply = await Promise.race([next(), stopped.promise]);
    if (reply.type === 'failed') throw new Error(failureText(reply));
    if (reply.type !== 'done') throw new Error(panelTexts().export.motionFailed);
    report(1);
    return new Blob([reply.bytes], { type: MIME[format] });
  } finally {
    options.signal?.removeEventListener('abort', abort);
    worker.onmessage = null;
    worker.onerror = null;
    worker.onmessageerror = null;
    waiter = undefined;
    worker.terminate();
  }
}
