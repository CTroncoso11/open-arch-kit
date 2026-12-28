/** What a `VideoFrame` of these pixels is: the colours of television, as every player reads a VP8 video that says nothing. */
export const I420_FRAME = { format: 'I420', colorSpace: { fullRange: false, matrix: 'smpte170m', primaries: 'bt709', transfer: 'iec61966-2-1' } } as const;

/**
 * RGBA pixels as I420. An encoder that converts them itself chooses its own colours, and many players do not ask which.
 * I420 has even sizes: an odd one repeats its last row or column, because to stretch it would blur the whole drawing.
 * The headless browser runs the source of this function: it uses nothing from outside and names no function inside.
 */
export function i420Of(rgba: ArrayLike<number>, width: number, height: number): Uint8Array<ArrayBuffer> {
  const [evenWidth, evenHeight] = [width + (width % 2), height + (height % 2)];
  const size = evenWidth * evenHeight;
  const out = new Uint8Array(size + size / 2);
  let light = 0;
  for (let y = 0; y < evenHeight; y++) {
    const row = Math.min(y, height - 1) * width;
    for (let x = 0; x < evenWidth; x++) {
      const i = (row + Math.min(x, width - 1)) * 4;
      out[light++] = 16.5 + (65.481 * (rgba[i] ?? 0) + 128.553 * (rgba[i + 1] ?? 0) + 24.966 * (rgba[i + 2] ?? 0)) / 255;
    }
  }
  let at = size;
  for (let y = 0; y < height; y += 2) {
    const nextRow = y + 1 < height ? width * 4 : 0;
    for (let x = 0; x < width; x += 2) {
      const next = x + 1 < width ? 4 : 0;
      const i = (y * width + x) * 4;
      const down = i + nextRow;
      const red = (rgba[i] ?? 0) + (rgba[i + next] ?? 0) + (rgba[down] ?? 0) + (rgba[down + next] ?? 0);
      const green = (rgba[i + 1] ?? 0) + (rgba[i + next + 1] ?? 0) + (rgba[down + 1] ?? 0) + (rgba[down + next + 1] ?? 0);
      const blue = (rgba[i + 2] ?? 0) + (rgba[i + next + 2] ?? 0) + (rgba[down + 2] ?? 0) + (rgba[down + next + 2] ?? 0);
      out[at] = 128.5 + (-37.797 * red - 74.203 * green + 112 * blue) / 1020;
      out[at + size / 4] = 128.5 + (112 * red - 93.786 * green - 18.214 * blue) / 1020;
      at++;
    }
  }
  return out;
}
