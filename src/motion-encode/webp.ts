import { serverTexts } from 'oak-format/engine/i18n/server.js';
import { asciiAt, asciiBytes, concatBytes } from './bytes.js';
import type { ScenePlay } from 'oak-format/engine/motion-encode/loop.js';

export interface WebpImage {
  width: number;
  height: number;
  alpha: boolean;
  /** The ALPH/VP8/VP8L chunks, header included. */
  chunks: Uint8Array[];
}

function riffChunk(type: string, data: Uint8Array): Uint8Array {
  const head = new Uint8Array(8);
  head.set(asciiBytes(type), 0);
  new DataView(head.buffer).setUint32(4, data.length, true);
  return concatBytes([head, data, new Uint8Array(data.length % 2)]);
}

function uint24(value: number): Uint8Array {
  if (!Number.isInteger(value) || value < 0 || value > 0xffffff) throw new RangeError(`Value ${value} does not fit in 24 bits.`);
  const b = new Uint8Array(3);
  b[0] = value & 0xff;
  b[1] = (value >>> 8) & 0xff;
  b[2] = (value >>> 16) & 0xff;
  return b;
}

function uintLE(bytes: Uint8Array, offset: number, length: number): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let value = 0;
  for (let i = length - 1; i >= 0; i--) value = value * 256 + view.getUint8(offset + i);
  return value;
}

/** The bitstream chunks and size of a still WebP, as Chrome screenshots write it. */
export function readWebp(file: Uint8Array): WebpImage {
  if (asciiAt(file, 0, 4) !== 'RIFF' || asciiAt(file, 8, 4) !== 'WEBP') throw new Error(serverTexts().export.notWebp);
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const image: WebpImage = { width: 0, height: 0, alpha: false, chunks: [] };
  for (let off = 12; off + 8 <= file.length; ) {
    const type = asciiAt(file, off, 4);
    const size = view.getUint32(off + 4, true);
    const data = file.subarray(off + 8, off + 8 + size);
    if (type === 'VP8X') {
      image.alpha = ((data[0] ?? 0) & 0x10) !== 0;
      image.width = uintLE(data, 4, 3) + 1;
      image.height = uintLE(data, 7, 3) + 1;
    } else if (type === 'ALPH' || type === 'VP8 ' || type === 'VP8L') {
      image.chunks.push(riffChunk(type, data));
      if (type === 'ALPH') image.alpha = true;
      if (type === 'VP8 ' && image.width === 0) {
        const dataView = new DataView(data.buffer, data.byteOffset, data.byteLength);
        image.width = dataView.getUint16(6, true) & 0x3fff;
        image.height = dataView.getUint16(8, true) & 0x3fff;
      }
      if (type === 'VP8L' && image.width === 0) {
        const bits = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(1, true);
        image.width = (bits & 0x3fff) + 1;
        image.height = ((bits >>> 14) & 0x3fff) + 1;
        image.alpha = ((bits >>> 28) & 1) === 1;
      }
    }
    off += 8 + size + (size % 2);
  }
  if (image.chunks.length === 0 || image.width === 0) throw new Error(serverTexts().export.emptyWebp);
  return image;
}

export interface WebpOptions extends Pick<ScenePlay, 'once'> {
  fps: number;
}

export interface WebpWriter {
  add(frame: Uint8Array): void;
  finish(): Uint8Array;
}

/** An animated WebP written one still frame at a time. */
export function createWebp({ fps, once = false }: WebpOptions): WebpWriter {
  const header = new Uint8Array(10);
  const frames: Uint8Array[] = [];
  let width = 0;
  let height = 0;
  let alpha = false;
  let count = 0;
  let pending: { image: WebpImage; index: number } | undefined;
  const at = (i: number): number => Math.round((i * 1000) / fps);
  const writeFrame = (next: number): void => {
    if (!pending) return;
    const { image, index } = pending;
    frames.push(
      riffChunk(
        'ANMF',
        concatBytes([
          uint24(0),
          uint24(0),
          uint24(image.width - 1),
          uint24(image.height - 1),
          uint24(Math.max(1, at(next) - at(index))),
          Uint8Array.from([0x02]),
          ...image.chunks,
        ]),
      ),
    );
    pending = undefined;
  };
  return {
    add(frame) {
      const image = readWebp(frame);
      width = Math.max(width, image.width);
      height = Math.max(height, image.height);
      alpha ||= image.alpha;
      count++;
      writeFrame(count - 1);
      pending = { image, index: count - 1 };
    },
    finish() {
      if (count === 0) throw new Error(serverTexts().export.noWebpFrames);
      writeFrame(count);
      header[0] = 0x02 | (alpha ? 0x10 : 0);
      header.set(uint24(width - 1), 4);
      header.set(uint24(height - 1), 7);
      const body = concatBytes([asciiBytes('WEBP'), riffChunk('VP8X', header), riffChunk('ANIM', Uint8Array.from([0, 0, 0, 0, once ? 1 : 0, 0])), ...frames]);
      const riff = new Uint8Array(8);
      riff.set(asciiBytes('RIFF'), 0);
      new DataView(riff.buffer).setUint32(4, body.length, true);
      return concatBytes([riff, body]);
    },
  };
}

/** An animated WebP from still WebP frames: each frame replaces the last (no blending), so transparency stays clean. */
export function muxWebp(frames: readonly Uint8Array[], fps: number, { once = false }: ScenePlay = {}): Uint8Array {
  const writer = createWebp({ fps, once });
  for (const frame of frames) writer.add(frame);
  return writer.finish();
}
