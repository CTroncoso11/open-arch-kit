import { describe, expect, it } from 'vitest';
import { serverTexts } from 'oak-format/engine/i18n/server.js';
import { createGif, encodeGif, type Rgba } from './gif.js';

function pixels(width: number, height: number, seed: number): Uint8Array {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4;
      data[at] = (x * 53 + seed * 17) & 0xff;
      data[at + 1] = (y * 97 + seed * 29) & 0xff;
      data[at + 2] = ((x + y) * 31 + seed * 11) & 0xff;
      data[at + 3] = (x + y + seed) % 3 === 0 ? 0 : 255;
    }
  }
  return data;
}

function view(data: Uint8Array, offset: number, tail: number): Uint8Array {
  const backing = new Uint8Array(offset + data.length + tail);
  backing.fill(0x9b);
  backing.set(data, offset);
  return backing.subarray(offset, offset + data.length);
}

function rgba(width: number, height: number, seed: number): Rgba {
  return { width, height, data: pixels(width, height, seed) };
}

describe('encodeGif', () => {
  const width = 4;
  const height = 4;
  const first = rgba(width, height, 1);

  it.each([
    ['a larger aligned buffer with an offset', 8, 0],
    ['a non-aligned offset', 1, 3],
    ['trailing bytes in the backing buffer', 0, 8],
  ])('uses only the frame view with %s', (_name, offset, tail) => {
    const data = view(first.data, offset, tail);
    expect(encodeGif([{ width, height, data }], 20, true)).toEqual(encodeGif([first], 20, true));
  });

  it('uses only the frame view for later frames', () => {
    const second = rgba(width, height, 2);
    const data = view(second.data, 12, 0);
    expect(encodeGif([first, { width, height, data }], 13, false)).toEqual(encodeGif([first, second], 13, false));
  });

  it('writes the same bytes one frame at a time', () => {
    const frames = [rgba(width, height, 1), rgba(width, height, 2), rgba(width, height, 3)];
    const writer = createGif({ fps: 13, transparent: true });
    for (const frame of frames) writer.add(frame);
    expect(writer.finish()).toEqual(encodeGif(frames, 13, true));
  });

  it('gives a frame its own palette only when it brings colours the current one lacks', () => {
    const solid = (...rgb: number[]): Rgba => ({ width, height, data: Uint8Array.from(Array.from({ length: width * height }, () => [...rgb, 255]).flat()) });
    const white = solid(255, 255, 255);
    const tables = (frames: Rgba[]): number[] => {
      const bytes = encodeGif(frames, 20, false);
      return [...bytes].flatMap((byte, i) => (byte === 0x2c && bytes[i + 5] === width && bytes[i + 7] === height ? [(bytes[i + 9] ?? 0) >> 7] : []));
    };
    expect(tables([white, solid(250, 252, 250), white])).toEqual([0, 0, 0]);
    expect(tables([white, solid(34, 85, 204), solid(34, 85, 204)])).toEqual([0, 1, 1]);
  });

  it('follows a colour that moves little by little in a drawing with actions or animations', () => {
    const solid = (rgb: readonly number[]): Rgba => ({ width, height, data: Uint8Array.from(Array.from({ length: width * height }, () => [...rgb, 255]).flat()) });
    const [from, to] = [[251, 243, 234], [122, 139, 47]] as const;
    const seen = from.map((value, i) => Array.from({ length: 40 }, (_, n) => Math.round(value + (((to[i] ?? 0) - value) * n) / 39)));
    const frames = Array.from({ length: 40 }, (_, n) => solid(seen.map((values) => values[n] ?? 0)));
    const palettes = (bytes: Uint8Array): number => new Set([...bytes].flatMap((byte, i) => (byte === 0x2c && bytes[i + 5] === width && bytes[i + 7] === height ? [bytes.subarray(i + 10, i + 13).join()] : []))).size;
    expect(palettes(encodeGif(frames, 20, false, { scene: true }))).toBeGreaterThanOrEqual(10);
    expect(palettes(encodeGif(frames, 20, false))).toBeLessThan(8);
  });

  it('keeps the hue of a pale colour in a drawing with actions', () => {
    const [box, grey, edge] = [[253, 234, 234], [249, 239, 240], [248, 235, 239]] as const;
    const list = Array.from({ length: width * height }, (_, i) => (i === 0 ? edge : i < 10 ? box : grey));
    const bytes = encodeGif([{ width, height, data: Uint8Array.from(list.flatMap((rgb) => [...rgb, 255])) }], 20, false, { scene: true });
    const image = bytes.findIndex((byte, i) => byte === 0x2c && bytes[i + 5] === width && bytes[i + 7] === height);
    // The first codes of an image are one for each pixel, after the one that clears the table.
    const bits = (bytes[image + 10] ?? 0) + 1;
    const codes = [...bytes.subarray(image + 12, image + 20)].reduce((sum, byte, i) => sum + BigInt(byte) * 256n ** BigInt(i), 0n);
    const second = Number((codes >> BigInt(2 * bits)) & ((1n << BigInt(bits)) - 1n));
    expect(second).toBeLessThan(256);
    expect(Math.hypot(...box.map((value, i) => value - (bytes[13 + second * 3 + i] ?? 0)))).toBeLessThan(3);
  });

  it('gives a pale colour that comes little by little a palette with its hue', () => {
    const greys = [[255, 255, 255], [241, 239, 236], [245, 245, 245]] as const;
    const to = [234, 246, 237] as const;
    const steps = Array.from({ length: 10 }, (_, n) => to.map((value) => Math.round(255 + ((value - 255) * n) / 9)));
    const bytes = encodeGif(steps.map((rgb) => ({ width, height, data: Uint8Array.from(Array.from({ length: width * height }, (_, i) => [...(greys[i] ?? rgb), 255]).flat()) })), 20, false, { scene: true });
    const last = Math.max(...Array.from(bytes, (byte, i) => (byte === 0x2c && bytes[i + 5] === width && bytes[i + 7] === height ? i : -1)));
    const table = Array.from({ length: 2 << ((bytes[last + 9] ?? 0) & 7) }, (_, i) => [...bytes.subarray(last + 10 + i * 3, last + 13 + i * 3)]);
    const [nearest = []] = table.map((rgb) => rgb.map((value, i) => value - (to[i] ?? 0))).sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
    expect(Math.hypot(...nearest)).toBeLessThan(10);
    expect(Math.max(...nearest) - Math.min(...nearest)).toBeLessThan(7);
  });

  it('plays once when the drawing does', () => {
    const loops = (bytes: Uint8Array): boolean => String.fromCharCode(...bytes).includes('NETSCAPE2.0');
    expect([loops(encodeGif([first], 20, false, { once: true })), loops(encodeGif([first], 20, false))]).toEqual([false, true]);
  });

  it('encodes each frame when it is added', () => {
    const first = rgba(width, height, 1);
    const second = rgba(width, height, 2);
    const expected = encodeGif([first, second], 13, false);
    const writer = createGif({ fps: 13, transparent: false });
    writer.add(first);
    writer.add(second);
    first.data.fill(0);
    second.data.fill(0);
    expect(writer.finish()).toEqual(expected);
  });

  it('rejects finishing without frames', () => {
    expect(() => createGif({ fps: 20, transparent: false }).finish()).toThrow(serverTexts().export.noGifFrames);
  });
});
