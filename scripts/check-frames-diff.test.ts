import { describe, expect, it } from 'vitest';
import { cropOf, halfColour, worstBlock } from './check-frames-diff.js';

type Paint = (x: number, y: number) => readonly [number, number, number];
const image = (width: number, height: number, paint: Paint) => {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set([...paint(x, y), 255], (y * width + x) * 4);
  return { width, height, data };
};
const box = (left: number, top: number, size = 14): Paint => (x, y) => (x >= left && x < left + size && y >= top && y < top + size ? [195, 60, 0] : [255, 255, 255]);

describe('worstBlock', () => {
  const still = image(100, 80, box(20, 20));

  it('finds nothing in the same image, moved by one pixel or with colours near it', () => {
    expect(worstBlock(still, still, 24).share).toBe(0);
    expect(worstBlock(still, image(100, 80, box(21, 20)), 24).share).toBe(0);
    const near = image(100, 80, (x, y) => (box(20, 20)(x, y)[2] === 0 ? [185, 70, 15] : [250, 250, 250]));
    expect(worstBlock(still, near, 24).share).toBe(0);
  });

  it('finds a small thing that is in another place or missing, and says where', () => {
    const moved = worstBlock(still, image(100, 80, box(60, 40)), 24);
    expect(moved.share).toBeGreaterThan(0.5);
    const missing = worstBlock(still, image(100, 80, () => [255, 255, 255]), 24);
    expect(missing.share).toBeGreaterThan(0.5);
    expect([missing.x, missing.y]).toEqual([16, 16]);
    expect(worstBlock(image(100, 80, () => [255, 255, 255]), still, 24).share).toBeGreaterThan(0.5);
  });

  it('counts a different size as another drawing', () => {
    expect(worstBlock(still, image(90, 80, box(20, 20)), 24).share).toBe(1);
    expect(worstBlock(still, image(99, 79, box(20, 20)), 24).share).toBe(0);
  });
});

describe('halfColour', () => {
  const line = (top: number) => image(8, 8, (_x, y) => (y >= top && y < top + 2 ? [195, 60, 0] : [255, 255, 255]));
  const colourAt = ({ width, data }: ReturnType<typeof halfColour>, x: number, y: number): number[] => [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 3)];

  it('keeps a line that fills its pairs of pixels, and mixes one that is between two', () => {
    expect(colourAt(halfColour(line(2), { x: 0, y: 0 }), 3, 2)).toEqual([195, 60, 0]);
    expect(colourAt(halfColour(line(3), { x: 0, y: 0 }), 3, 3)).toEqual([144, 77, 47]);
    expect(colourAt(halfColour(line(3), { x: 0, y: 0 }), 3, 0)).toEqual([255, 255, 255]);
  });

  it('counts the pairs from where the image is in the frame', () => {
    expect(colourAt(halfColour(line(3), { x: 38, y: 75 }), 3, 3)).toEqual([195, 60, 0]);
  });
});

it('cropOf takes a part of an image, and only what there is of it', () => {
  const cut = cropOf(image(100, 80, box(20, 20)), { x: 20, y: 20, width: 14, height: 14 });
  expect([cut.width, cut.height, ...cut.data.subarray(0, 4)]).toEqual([14, 14, 195, 60, 0, 255]);
  expect(cropOf(cut, { x: 10, y: 0, width: 14, height: 14 }).width).toBe(4);
});
