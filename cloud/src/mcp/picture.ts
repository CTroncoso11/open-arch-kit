import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import { standaloneSvg } from 'oak-format/engine/standalone-svg.js';
import type { ExportTheme } from 'oak-format/engine/theme.js';
import type { RenderedDiagram } from 'oak-format/engine/types.js';
import { plainSvg } from './plain-svg.js';

const FONTS = fileURLToPath(new URL('../../assets/fonts/', import.meta.url));
const FONT_FILES = ['Lato-Regular.ttf', 'Lato-Bold.ttf', 'Lato-Black.ttf', 'CascadiaMono.ttf'].map((file) => join(FONTS, file));

const LONGEST_SIDE = 2000;
const MAX_SCALE = 2;
/** Clients cut a tool result at about 150,000 characters, and an image travels in base64. */
export const MAX_PNG_BYTES = 96 * 1024;
/** The bytes of a drawing grow with its scale to a power: near 1 for lines and letters, more when it is crowded. */
const [GROWTH, CROWDED_GROWTH] = [1.15, 1.4];
const [LEAST_GROWTH, MOST_GROWTH] = [0.9, 2];
/** A little under the limit, so that the next image is most times the last one. */
const SPARE = 0.98;

function pngAt(svg: string, scale: number): Buffer {
  return new Resvg(svg, {
    fitTo: { mode: 'zoom', value: scale },
    font: { loadSystemFonts: false, fontFiles: FONT_FILES, defaultFontFamily: 'Lato', sansSerifFamily: 'Lato', monospaceFamily: 'Cascadia Mono' },
    logLevel: 'off',
  })
    .render()
    .asPng();
}

interface Try {
  scale: number;
  bytes: number;
}

/** The scale for an image that fits, from the last one that did not and, when there is one, from how much the one before weighed. */
function fittingScale({ scale, bytes }: Try, before: Try | undefined): number {
  const guess = bytes > 2 * MAX_PNG_BYTES ? CROWDED_GROWTH : GROWTH;
  const growth = before ? Math.min(MOST_GROWTH, Math.max(LEAST_GROWTH, Math.log(before.bytes / bytes) / Math.log(before.scale / scale))) : guess;
  return scale * SPARE * (MAX_PNG_BYTES / bytes) ** (1 / growth);
}

export interface Picture {
  png: Buffer;
  /** The pixels of the image for each one of the drawing. */
  scale: number;
}

/** The PNG of a drawing without a browser, as large as a client takes it. */
export function pictureOf({ svg, width, height }: RenderedDiagram, theme: ExportTheme | undefined, isPart = false): Picture {
  const plain = plainSvg(standaloneSvg(svg, { theme, background: 'solid' }), isPart);
  let scale = Math.min(MAX_SCALE, LONGEST_SIDE / Math.max(width, height));
  let png = pngAt(plain, scale);
  let before: Try | undefined;
  while (png.length > MAX_PNG_BYTES) {
    const last = { scale, bytes: png.length };
    scale = fittingScale(last, before);
    before = last;
    png = pngAt(plain, scale);
  }
  return { png, scale };
}
