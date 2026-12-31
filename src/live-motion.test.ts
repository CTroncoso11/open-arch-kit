import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { decodePng } from './live-motion.js';

const chunk = (type: string, data: Buffer): Buffer => {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  return Buffer.concat([head, data, Buffer.alloc(4)]);
};

const png = (width: number, height: number, raw: Buffer): Buffer => {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
};

describe('decodePng', () => {
  it('reads an image', () => {
    expect([...decodePng(png(1, 1, Buffer.from([0, 1, 2, 3, 4]))).data]).toEqual([1, 2, 3, 4]);
  });

  it('refuses a size that would fill the memory', () => {
    expect(() => decodePng(png(0xffffffff, 0xffffffff, Buffer.alloc(5)))).toThrow('demasiado grande');
  });

  it('refuses data that is longer or shorter than its size', () => {
    expect(() => decodePng(png(1, 1, Buffer.alloc(50_000_000)))).toThrow();
    expect(() => decodePng(png(100, 100, Buffer.alloc(5)))).toThrow('no están completos');
  });
});
