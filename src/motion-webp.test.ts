import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { exportDiagram } from './api.js';
import { closeBrowser } from './browser.js';
import { muxWebp, readWebp } from './live-motion.js';

const SPEC = { type: 'flow', nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], edges: [{ from: 'a', to: 'b' }] };
const dir = mkdtempSync(join(tmpdir(), 'oak-motion-webp-'));

afterAll(async () => {
  await closeBrowser();
  rmSync(dir, { recursive: true, force: true });
});

interface Chunk {
  type: string;
  data: Buffer;
}

function chunksOf(riff: Buffer, from = 12, to = riff.length): Chunk[] {
  const out: Chunk[] = [];
  for (let off = from; off + 8 <= to; ) {
    const size = riff.readUInt32LE(off + 4);
    out.push({ type: riff.toString('ascii', off, off + 4), data: riff.subarray(off + 8, off + 8 + size) });
    off += 8 + size + (size % 2);
  }
  return out;
}

/** A still lossless WebP: VP8X (alpha) + VP8L whose header carries the size. */
function still(width: number, height: number): Buffer {
  const vp8x = Buffer.alloc(10);
  vp8x[0] = 0x10;
  vp8x.writeUIntLE(width - 1, 4, 3);
  vp8x.writeUIntLE(height - 1, 7, 3);
  const vp8l = Buffer.alloc(5);
  vp8l[0] = 0x2f;
  vp8l.writeUInt32LE((width - 1) | ((height - 1) << 14) | (1 << 28), 1);
  const chunk = (type: string, data: Buffer): Buffer => {
    const head = Buffer.alloc(8);
    head.write(type, 0, 'ascii');
    head.writeUInt32LE(data.length, 4);
    return Buffer.concat([head, data, Buffer.alloc(data.length % 2)]);
  };
  const body = Buffer.concat([Buffer.from('WEBP'), chunk('VP8X', vp8x), chunk('ICCP', Buffer.alloc(4)), chunk('VP8L', vp8l)]);
  const riff = Buffer.alloc(8);
  riff.write('RIFF');
  riff.writeUInt32LE(body.length, 4);
  return Buffer.concat([riff, body]);
}

describe('muxWebp', () => {
  it('reads the size and alpha of a still WebP and drops the color profile', () => {
    const img = readWebp(still(30, 20));
    expect(img).toMatchObject({ width: 30, height: 20, alpha: true });
    expect(img.chunks.map((c) => c.toString('ascii', 0, 4))).toEqual(['VP8L']);
  });

  it('writes a looping animation with one non-blending frame per still', () => {
    const out = muxWebp([still(30, 20), still(30, 20), still(30, 20)], 3);
    expect(out.toString('ascii', 0, 4)).toBe('RIFF');
    expect(out.readUInt32LE(4)).toBe(out.length - 8);
    const top = chunksOf(out);
    expect(top.map((c) => c.type)).toEqual(['VP8X', 'ANIM', 'ANMF', 'ANMF', 'ANMF']);
    const [vp8x, anim] = top;
    expect(vp8x?.data[0]).toBe(0x12);
    expect(vp8x?.data.readUIntLE(4, 3)).toBe(29);
    expect(vp8x?.data.readUIntLE(7, 3)).toBe(19);
    expect(anim?.data.readUInt16LE(4)).toBe(0);
    const frames = top.slice(2).map((c) => c.data);
    expect(frames.map((f) => f.readUIntLE(12, 3))).toEqual([333, 334, 333]);
    expect(frames.every((f) => f[15] === 0x02)).toBe(true);
    expect(chunksOf(frames[0] ?? Buffer.alloc(0), 16).map((c) => c.type)).toEqual(['VP8L']);
  });

  it('refuses files that are not WebP', () => {
    expect(() => muxWebp([Buffer.from('not a webp image')], 20)).toThrow('No es un WebP.');
  });
});

describe('WebP export', () => {
  it('writes a still WebP and an animated WebP that keeps transparency', { timeout: 90_000 }, async () => {
    const res = await exportDiagram(SPEC, dir, 'd', ['webp', 'webp-animated'], { background: 'transparent' });
    const still = readFileSync(res.files.webp ?? '');
    expect(still.toString('ascii', 8, 12)).toBe('WEBP');
    expect(chunksOf(still).some((c) => c.type === 'ANIM')).toBe(false);
    const moving = readFileSync(res.files['webp-animated'] ?? '');
    expect(res.files['webp-animated']).toMatch(/d\.animated\.webp$/);
    const top = chunksOf(moving);
    expect(top.filter((c) => c.type === 'ANMF')).toHaveLength(40);
    expect((top[0]?.data[0] ?? 0) & 0x10).toBe(0x10);
  });
});
