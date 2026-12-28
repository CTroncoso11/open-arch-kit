import { describe, expect, it } from 'vitest';
import { serverTexts } from 'oak-format/engine/i18n/server.js';
import { createWebp, muxWebp } from './webp.js';

function riffChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + data.length + (data.length % 2));
  for (let i = 0; i < 4; i++) out[i] = type.charCodeAt(i);
  new DataView(out.buffer).setUint32(4, data.length, true);
  out.set(data, 8);
  return out;
}

function stillWebp(width: number, height: number): Uint8Array {
  const vp8x = new Uint8Array(10);
  vp8x[4] = (width - 1) & 0xff;
  vp8x[5] = ((width - 1) >>> 8) & 0xff;
  vp8x[6] = ((width - 1) >>> 16) & 0xff;
  vp8x[7] = (height - 1) & 0xff;
  vp8x[8] = ((height - 1) >>> 8) & 0xff;
  vp8x[9] = ((height - 1) >>> 16) & 0xff;
  const vp8l = new Uint8Array(8);
  vp8l[0] = 0x2f;
  new DataView(vp8l.buffer).setUint32(1, ((width - 1) | ((height - 1) << 14)) >>> 0, true);
  const body = new Uint8Array([
    ...'WEBP'.split('').map((c) => c.charCodeAt(0)),
    ...riffChunk('VP8X', vp8x),
    ...riffChunk('VP8L', vp8l),
  ]);
  const riff = new Uint8Array(8);
  for (let i = 0; i < 4; i++) riff[i] = 'RIFF'.charCodeAt(i);
  new DataView(riff.buffer).setUint32(4, body.length, true);
  return new Uint8Array([...riff, ...body]);
}

describe('muxWebp', () => {
  const frame = stillWebp(2, 3);

  it('throws a RangeError when a duration does not fit in 24 bits', () => {
    expect(() => muxWebp([frame], 1e-6)).toThrow(RangeError);
  });

  it('throws a RangeError when a duration is not a finite number', () => {
    expect(() => muxWebp([frame], Number.NaN)).toThrow(RangeError);
  });

  it('writes the same bytes one frame at a time', () => {
    const frames = [stillWebp(2, 3), stillWebp(2, 3), stillWebp(2, 3)];
    const writer = createWebp({ fps: 7 });
    for (const item of frames) writer.add(item);
    expect(writer.finish()).toEqual(muxWebp(frames, 7));
  });

  it('reads each frame when it is added', () => {
    const first = stillWebp(2, 3);
    const second = stillWebp(2, 3);
    const expected = muxWebp([first, second], 7);
    const writer = createWebp({ fps: 7 });
    writer.add(first);
    writer.add(second);
    first.fill(0);
    second.fill(0);
    expect(writer.finish()).toEqual(expected);
  });

  it('plays once when the drawing does', () => {
    const loopsOf = (bytes: Uint8Array): number | undefined => bytes[String.fromCharCode(...bytes).indexOf('ANIM') + 12];
    const frame = stillWebp(2, 2);
    expect([loopsOf(muxWebp([frame], 20, { once: true })), loopsOf(muxWebp([frame], 20))]).toEqual([1, 0]);
  });

  it('rejects finishing without frames', () => {
    expect(() => createWebp({ fps: 20 }).finish()).toThrow(serverTexts().export.noWebpFrames);
  });
});
