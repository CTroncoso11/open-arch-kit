import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { encodeGif as legacyEncodeGif, muxWebm as legacyMuxWebm, muxWebp as legacyMuxWebp, readWebp as legacyReadWebp } from '../live-motion.js';
import { encodeGif, type Rgba } from './gif.js';
import { muxWebm } from './webm.js';
import { muxWebp, readWebp } from './webp.js';

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

function pngOf(frame: Rgba): Buffer {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, frame.width);
  view.setUint32(4, frame.height);
  header[8] = 8;
  header[9] = 6;
  const raw = new Uint8Array(frame.height * (frame.width * 4 + 1));
  for (let y = 0; y < frame.height; y++) {
    raw[y * (frame.width * 4 + 1)] = 0;
    raw.set(frame.data.subarray(y * frame.width * 4, (y + 1) * frame.width * 4), y * (frame.width * 4 + 1) + 1);
  }
  const signature = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const parts = [signature, chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array())];
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return Buffer.from(out);
}

function frame(width: number, height: number, transparent: boolean, seed: number): Rgba {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4;
      data[at] = (x * 53 + seed * 17) & 0xff;
      data[at + 1] = (y * 97 + seed * 29) & 0xff;
      data[at + 2] = ((x + y) * 31 + seed * 11) & 0xff;
      data[at + 3] = transparent && (x + y + seed) % 3 === 0 ? 0 : 255;
    }
  }
  return { width, height, data };
}

function riffChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + data.length + (data.length % 2));
  const view = new DataView(out.buffer);
  for (let i = 0; i < 4; i++) out[i] = type.charCodeAt(i);
  view.setUint32(4, data.length, true);
  out.set(data, 8);
  return out;
}

function stillWebp(width: number, height: number, alpha: boolean, seed: number): Buffer {
  const vp8x = new Uint8Array(10);
  vp8x[0] = alpha ? 0x10 : 0;
  vp8x[4] = (width - 1) & 0xff;
  vp8x[5] = ((width - 1) >>> 8) & 0xff;
  vp8x[6] = ((width - 1) >>> 16) & 0xff;
  vp8x[7] = (height - 1) & 0xff;
  vp8x[8] = ((height - 1) >>> 8) & 0xff;
  vp8x[9] = ((height - 1) >>> 16) & 0xff;
  const vp8l = new Uint8Array(4 + 1 + (seed % 5));
  vp8l[0] = 0x2f;
  const val = ((width - 1) | ((height - 1) << 14) | ((alpha ? 1 : 0) << 28)) >>> 0;
  new DataView(vp8l.buffer).setUint32(1, val, true);
  for (let i = 5; i < vp8l.length; i++) vp8l[i] = seed * 7 + i;
  const body = Buffer.concat([
    Buffer.from('WEBP'),
    Buffer.from(riffChunk('VP8X', vp8x)),
    Buffer.from(riffChunk('ICCP', new Uint8Array(3))),
    Buffer.from(riffChunk('VP8L', vp8l)),
  ]);
  const riff = Buffer.alloc(8);
  riff.write('RIFF', 0, 'ascii');
  riff.writeUInt32LE(body.length, 4);
  return Buffer.concat([riff, body]);
}

function sha(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

const opaqueOne = [frame(3, 5, false, 1)];
const opaqueMany = [frame(5, 3, false, 2), frame(5, 3, false, 3), frame(5, 3, false, 4), frame(5, 3, false, 5)];
const clearOne = [frame(1, 1, true, 6)];
const clearMany = [frame(7, 5, true, 7), frame(7, 5, true, 8), frame(7, 5, true, 9)];
const paletteOne = [frame(23, 23, false, 10)];
const chunks = [
  { data: Uint8Array.from([1, 2, 3]), timestamp: 0, key: true },
  { data: Uint8Array.from([4, 5]), timestamp: 50_000, key: false },
  { data: Uint8Array.from([6, 7, 8, 9]), timestamp: 1_000_000, key: true },
  { data: Uint8Array.from([10]), timestamp: 1_050_000, key: false },
];
const oneChunk = [{ data: Uint8Array.from([9, 8, 7]), timestamp: 0, key: true }];
const largeChunks = [
  { data: Uint8Array.from({ length: 20_000 }, (_, i) => (i * 37 + 11) & 0xff), timestamp: 0, key: true },
];
const webpOne = [stillWebp(3, 5, false, 1)];
const webpMany = [stillWebp(7, 5, true, 2), stillWebp(7, 5, true, 3), stillWebp(7, 5, true, 4)];
const webpReadStill = stillWebp(9, 4, true, 5);

describe('golden bytes', () => {
  it('keeps the exact GIF bytes for opaque, transparent, odd, single and repeated frames', () => {
    expect(sha(encodeGif(opaqueOne, 20, false))).toBe('aec706e36114fe59fefcd82ded48387ac360fa9eba4bd97ee6514d34fdd46091');
    expect(sha(encodeGif(opaqueMany, 13, false))).toBe('66f34409d157e5ea2787cb9920d8e1fec7a7a730303092a2f6d70102ec98bd23');
    expect(sha(encodeGif(clearOne, 20, true))).toBe('50ddf0ba2332cf8985c7df252757dd1a277efd2580b22fad8ff34f4dd3016e3c');
    expect(sha(encodeGif(clearMany, 7, true))).toBe('a60af380697efd32b0ecf674895cb892c65c69ab165df525bb311e54f3bcc330');
  });

  it('quantizes a first frame with more than 256 colours', () => {
    const [only] = paletteOne;
    const colors = new Set<string>();
    for (let i = 0; i < (only?.data.length ?? 0); i += 4) {
      colors.add(`${only?.data[i]},${only?.data[i + 1]},${only?.data[i + 2]}`);
    }
    expect(colors.size).toBeGreaterThan(256);
    expect(sha(encodeGif(paletteOne, 20, false))).toBe('8a95fcbb40ac03b07829115cf26819b4a57917e4c7ffdc50c226eadac835bb0b');
  });

  it('keeps the exact WebM bytes for one and many chunks', () => {
    expect(sha(muxWebm(chunks, 5, 3, 1050))).toBe('081fefd0dc7c50b229cdc852a260fb341c28d8885268b5ab87d739b6bbd51700');
    expect(sha(muxWebm(oneChunk, 1, 1, 500))).toBe('e92b9a05245515b1461225b2e89344a4893532651e47988dcfff7788aace0a91');
  });

  it('encodes a WebM chunk whose element needs a three-byte size', () => {
    expect(sha(muxWebm(largeChunks, 5, 3, 1050))).toBe('a981131df65fd344a63299d06656ae93c6d89618d636f022eaa2f660d53defa2');
  });

  it('keeps the exact WebP bytes and read metadata', () => {
    expect(sha(muxWebp(webpOne, 20))).toBe('986dc9a890a9798821eda34031dd8bbbfee40d1d99adad3fe49f1e2529731204');
    expect(sha(muxWebp(webpMany, 7))).toBe('689e52e60704b761045579ef5b2df5a95b7210907668bf644f76a80ed84ff2ab');
    const image = readWebp(webpReadStill);
    expect({
      width: image.width,
      height: image.height,
      alpha: image.alpha,
      chunks: image.chunks.map((c) => sha(c)),
    }).toEqual({ width: 9, height: 4, alpha: true, chunks: ['57099643118252973595fac7ac577b4d146aa7e520190f7d33a06a1557143063'] });
  });

  it('keeps the Node wrappers byte for byte equal to the shared encoders', () => {
    expect(sha(legacyEncodeGif(clearMany.map(pngOf), 7, true))).toBe('a60af380697efd32b0ecf674895cb892c65c69ab165df525bb311e54f3bcc330');
    expect(sha(legacyEncodeGif(paletteOne.map(pngOf), 20, false))).toBe('8a95fcbb40ac03b07829115cf26819b4a57917e4c7ffdc50c226eadac835bb0b');
    expect(sha(legacyMuxWebm(chunks.map((c) => ({ ...c, data: Buffer.from(c.data) })), 5, 3, 1050))).toBe(
      '081fefd0dc7c50b229cdc852a260fb341c28d8885268b5ab87d739b6bbd51700',
    );
    expect(sha(legacyMuxWebm(largeChunks.map((c) => ({ ...c, data: Buffer.from(c.data) })), 5, 3, 1050))).toBe(
      'a981131df65fd344a63299d06656ae93c6d89618d636f022eaa2f660d53defa2',
    );
    expect(sha(legacyMuxWebp(webpMany, 7))).toBe('689e52e60704b761045579ef5b2df5a95b7210907668bf644f76a80ed84ff2ab');
    expect(legacyReadWebp(webpReadStill).chunks.every((c) => Buffer.isBuffer(c))).toBe(true);
  });
});
