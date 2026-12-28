import { concatBytes, utf8Bytes } from './bytes.js';

export interface VideoChunk {
  data: Uint8Array;
  /** Microseconds from the start. */
  timestamp: number;
  key: boolean;
}

function idBytes(id: number): Uint8Array {
  const out: number[] = [];
  for (let v = id; v > 0; v = Math.floor(v / 256)) out.unshift(v % 256);
  return Uint8Array.from(out);
}

function sizeBytes(size: number): Uint8Array {
  let length = 1;
  while (size >= 2 ** (7 * length) - 1) length++;
  const out = new Uint8Array(length);
  let v = size;
  for (let i = length - 1; i >= 0; i--) {
    out[i] = v % 256;
    v = Math.floor(v / 256);
  }
  out[0] = (out[0] ?? 0) | (0x80 >> (length - 1));
  return out;
}

const element = (id: number, ...payload: Uint8Array[]): Uint8Array => {
  const body = concatBytes(payload);
  return concatBytes([idBytes(id), sizeBytes(body.length), body]);
};

const uint = (id: number, value: number): Uint8Array => element(id, value === 0 ? Uint8Array.from([0]) : idBytes(value));

const text = (id: number, value: string): Uint8Array => element(id, utf8Bytes(value));

function float(id: number, value: number): Uint8Array {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setFloat64(0, value);
  return element(id, b);
}

/** A WebM (Matroska) file with one VP8 track: a cluster per key frame, durations in milliseconds. */
export function muxWebm(chunks: readonly VideoChunk[], width: number, height: number, durationMs: number): Uint8Array {
  const header = element(0x1a45dfa3, uint(0x4286, 1), uint(0x42f7, 1), uint(0x42f2, 4), uint(0x42f3, 8), text(0x4282, 'webm'), uint(0x4287, 2), uint(0x4285, 2));
  const info = element(0x1549a966, uint(0x2ad7b1, 1_000_000), float(0x4489, durationMs), text(0x4d80, 'open-arch-kit'), text(0x5741, 'open-arch-kit'));
  const video = element(0xe0, uint(0xb0, width), uint(0xba, height));
  const tracks = element(0x1654ae6b, element(0xae, uint(0xd7, 1), uint(0x73c5, 1), uint(0x83, 1), text(0x86, 'V_VP8'), video));
  const clusters: Uint8Array[] = [];
  let blocks: Uint8Array[] = [];
  let start = 0;
  const close = (): void => {
    if (blocks.length > 0) clusters.push(element(0x1f43b675, uint(0xe7, start), ...blocks));
    blocks = [];
  };
  for (const chunk of chunks) {
    const ms = Math.round(chunk.timestamp / 1000);
    if (chunk.key || ms - start > 30_000) {
      close();
      start = ms;
    }
    const head = new Uint8Array(4);
    head[0] = 0x81;
    new DataView(head.buffer).setInt16(1, ms - start);
    head[3] = chunk.key ? 0x80 : 0;
    blocks.push(element(0xa3, head, chunk.data));
  }
  close();
  return concatBytes([header, element(0x18538067, info, tracks, ...clusters)]);
}
