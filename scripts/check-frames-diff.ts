import type { Rgba } from '../src/live-motion.js';
import type { MotionBox } from 'oak-format/engine/motion/index.js';

const BLOCK = 16;
/** A video has even sides, and a drawing may end in half a pixel. */
const SIZE_SLACK = 2;
const CHANNELS = [0, 1, 2] as const;

export interface BlockDifference {
  x: number;
  y: number;
  /** Part of the block that is different, from 0 to 1. */
  share: number;
}

/** Whether no pixel next to (x, y) in `other` has the colour that `image` has there. */
function isElsewhere(image: Rgba, other: Rgba, x: number, y: number, tolerance: number): boolean {
  const at = (y * image.width + x) * 4;
  return CHANNELS.some((channel) => {
    let low = 255;
    let high = 0;
    for (let ny = Math.max(0, y - 1); ny <= Math.min(other.height - 1, y + 1); ny++) {
      for (let nx = Math.max(0, x - 1); nx <= Math.min(other.width - 1, x + 1); nx++) {
        const value = other.data[(ny * other.width + nx) * 4 + channel] ?? 0;
        low = Math.min(low, value);
        high = Math.max(high, value);
      }
    }
    const value = image.data[at + channel] ?? 0;
    return value < low - tolerance || value > high + tolerance;
  });
}

/** The block of 16 pixels that differs the most, so a small packet in another place counts as much as a big box. The edges of the letters, that each format smooths in its way, do not count. */
export function worstBlock(a: Rgba, b: Rgba, tolerance: number): BlockDifference {
  if (Math.abs(a.width - b.width) > SIZE_SLACK || Math.abs(a.height - b.height) > SIZE_SLACK) return { x: 0, y: 0, share: 1 };
  const width = Math.min(a.width, b.width);
  const height = Math.min(a.height, b.height);
  let worst: BlockDifference = { x: 0, y: 0, share: 0 };
  for (let top = 0; top < height; top += BLOCK) {
    for (let left = 0; left < width; left += BLOCK) {
      let different = 0;
      for (let y = top; y < Math.min(top + BLOCK, height); y++) {
        for (let x = left; x < Math.min(left + BLOCK, width); x++) if (isElsewhere(a, b, x, y, tolerance) || isElsewhere(b, a, x, y, tolerance)) different++;
      }
      const share = different / (BLOCK * BLOCK);
      if (share > worst.share) worst = { x: left, y: top, share };
    }
  }
  return worst;
}

const LIGHT = [0.299, 0.587, 0.114] as const;

/** The image as a video keeps it: the light of each pixel, and one colour for each two by two. `at`: where the image starts in the frame. */
export function halfColour(image: Rgba, at: { x: number; y: number }): Rgba {
  const { width, height } = image;
  const data = Uint8Array.from(image.data);
  const cell = (start: number, end: number): number[] => [start, start + 1].filter((n) => n >= 0 && n < end);
  for (let top = -(Math.round(at.y) % 2); top < height; top += 2) {
    for (let left = -(Math.round(at.x) % 2); left < width; left += 2) {
      const pixels = cell(top, height).flatMap((y) => cell(left, width).map((x) => (y * width + x) * 4));
      const lights = pixels.map((i) => LIGHT.reduce((sum, part, channel) => sum + part * (image.data[i + channel] ?? 0), 0));
      for (const channel of CHANNELS) {
        const colour = pixels.reduce((sum, i, n) => sum + (image.data[i + channel] ?? 0) - (lights[n] ?? 0), 0) / pixels.length;
        pixels.forEach((i, n) => {
          data[i + channel] = Math.max(0, Math.min(255, Math.round((lights[n] ?? 0) + colour)));
        });
      }
    }
  }
  return { width, height, data };
}

/** A part of an image, to compare the drawing without the sheet that is around it. */
export function cropOf(image: Rgba, box: MotionBox): Rgba {
  const left = Math.max(0, Math.round(box.x));
  const top = Math.max(0, Math.round(box.y));
  const width = Math.min(Math.round(box.width), image.width - left);
  const height = Math.min(Math.round(box.height), image.height - top);
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const from = ((top + y) * image.width + left) * 4;
    data.set(image.data.subarray(from, from + width * 4), y * width * 4);
  }
  return { width, height, data };
}
