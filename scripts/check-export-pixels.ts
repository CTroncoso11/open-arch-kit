/** One level of 8-bit rounding is accepted after composing a half-transparent WebP pixel on white. */
export const WEBP_COMPOSED_TOLERANCE = 1;

function channel(pixel: number, shift: number): number {
  return (pixel >>> shift) & 255;
}

function alpha(pixel: number): number {
  return channel(pixel, 24);
}

/** Packs the colour of one RGBA pixel after drawing it on white, as little-endian 0x00BBGGRR. */
export function composeOnWhite(pixel: number): number {
  const r = channel(pixel, 0);
  const g = channel(pixel, 8);
  const b = channel(pixel, 16);
  const a = alpha(pixel);
  const white = 255 * (255 - a);
  const red = Math.round((r * a + white) / 255);
  const green = Math.round((g * a + white) / 255);
  const blue = Math.round((b * a + white) / 255);
  return red | (green << 8) | (blue << 16);
}

/** How different two pixels look: the sum of their channels on white, and their opacity. The own colour of one that is almost clear is noise. */
export function seenDifference(p: number, q: number): number {
  const [a, b] = [composeOnWhite(p), composeOnWhite(q)];
  return [0, 8, 16].reduce((sum, shift) => sum + Math.abs(channel(a, shift) - channel(b, shift)), Math.abs(alpha(p) - alpha(q)));
}

/** Largest composed RGB channel difference that counts as a WebP difference; zero when it is within tolerance. */
export function webpDifference(p: number, q: number): number {
  const composedP = composeOnWhite(p);
  const composedQ = composeOnWhite(q);
  if (composedP === composedQ) return 0;
  const delta = Math.max(
    Math.abs(channel(composedP, 0) - channel(composedQ, 0)),
    Math.abs(channel(composedP, 8) - channel(composedQ, 8)),
    Math.abs(channel(composedP, 16) - channel(composedQ, 16)),
  );
  const opaque = alpha(p) === 255 && alpha(q) === 255;
  return delta > (opaque ? 0 : WEBP_COMPOSED_TOLERANCE) ? delta : 0;
}
