import * as gifencModule from 'gifenc';
import type { GifColor, Gifenc, GifFormat } from 'gifenc';
import { serverTexts } from 'oak-format/engine/i18n/server.js';
import type { ScenePlay } from 'oak-format/engine/motion-encode/loop.js';

export interface Rgba {
  width: number;
  height: number;
  data: Uint8Array;
}

export interface GifOptions extends ScenePlay {
  fps: number;
  transparent: boolean;
}

export interface GifWriter {
  add(frame: Rgba): void;
  finish(): Uint8Array;
}

function isGifenc(value: unknown): value is Gifenc {
  if (typeof value !== 'object' || value === null) return false;
  return (
    'GIFEncoder' in value &&
    typeof value.GIFEncoder === 'function' &&
    'quantize' in value &&
    typeof value.quantize === 'function' &&
    'applyPalette' in value &&
    typeof value.applyPalette === 'function'
  );
}

/** Node sees the CommonJS build as a default object and the browser sees named exports: pick whichever they carry. */
const gifenc: Gifenc = isGifenc(gifencModule) ? gifencModule : gifencModule.default;

/** gifenc reads the whole backing buffer, so hand it an exact, 4-byte-aligned view. */
function rgbaBytes(data: Uint8Array): Uint8Array {
  const exact = data.byteOffset === 0 && data.byteLength === data.buffer.byteLength;
  const aligned = data.byteOffset % 4 === 0 && data.byteLength % 4 === 0;
  return exact && aligned ? data : data.slice();
}

type Apart = (red: number, green: number, blue: number) => number;

/** How far a colour of the palette is from the one it stands for, and up to where the change is not seen. */
interface Likeness {
  apart: Apart;
  reach: number;
}

const squares: Apart = (red, green, blue) => red ** 2 + green ** 2 + blue ** 2;
const USUAL: Likeness = { apart: squares, reach: 1200 };
/** For colours that move little by little, where a jump is seen, and most of all one of hue between pale colours: that part counts twice. */
const IN_SCENE: Likeness = { apart: (red, green, blue) => squares(red, green, blue) + squares(red - green, green - blue, blue - red), reach: 100 };

/** Whether a palette draws a frame well, remembering what it has already seen of the colours. */
class Coverage {
  private readonly seen = new Set<number>();
  private readonly palette: readonly GifColor[];
  private readonly clear: boolean;
  private readonly likeness: Likeness;

  /** The palette was made for `data`, so all of its colours count as covered. */
  constructor(palette: readonly GifColor[], clear: boolean, data: Uint8Array, likeness: Likeness) {
    this.palette = palette;
    this.clear = clear;
    this.likeness = likeness;
    for (let i = 0; i < data.length; i += 4) this.seen.add(Coverage.key(data, i));
  }

  private static key(data: Uint8Array, i: number): number {
    return (((data[i] ?? 0) >> 3) << 11) | (((data[i + 1] ?? 0) >> 2) << 5) | ((data[i + 2] ?? 0) >> 3);
  }

  private near(red: number, green: number, blue: number): boolean {
    const { apart, reach } = this.likeness;
    return this.palette.some(([a = 0, b = 0, c = 0, alpha = 255]) => alpha > 0 && apart(a - red, b - green, c - blue) <= reach);
  }

  holds(data: Uint8Array): boolean {
    for (let i = 0; i < data.length; i += 4) {
      if (this.clear && (data[i + 3] ?? 0) < 128) continue;
      const key = Coverage.key(data, i);
      if (this.seen.has(key)) continue;
      if (!this.near(data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0)) return false;
      this.seen.add(key);
    }
    return true;
  }
}

/**
 * Draws frames with a palette, each colour with the most alike. gifenc gives all the colours of a small group the one of the
 * first pixel that it finds, which can turn a whole box grey.
 */
function drawerOf(palette: readonly GifColor[], clear: number, { apart }: Likeness): (data: Uint8Array) => Uint8Array {
  const known = new Map<number, number>();
  const nearest = (red: number, green: number, blue: number): number => {
    let found = 0;
    let least = Infinity;
    palette.forEach(([a = 0, b = 0, c = 0], i) => {
      const distance = i === clear ? Infinity : apart(a - red, b - green, c - blue);
      if (distance >= least) return;
      least = distance;
      found = i;
    });
    return found;
  };
  return (data) => {
    const indexes = new Uint8Array(data.length / 4);
    for (let i = 0; i < indexes.length; i++) {
      const at = i * 4;
      const colour = ((data[at] ?? 0) << 16) | ((data[at + 1] ?? 0) << 8) | (data[at + 2] ?? 0);
      let index = clear >= 0 && (data[at + 3] ?? 0) < 128 ? clear : known.get(colour);
      if (index === undefined) {
        index = nearest(colour >> 16, (colour >> 8) & 0xff, colour & 0xff);
        known.set(colour, index);
      }
      indexes[i] = index;
    }
    return indexes;
  };
}

/** A GIF written one frame at a time. The first frame chooses the palette; one with colours that it lacks brings its own for itself and the next ones. */
export function createGif({ fps, transparent, scene = false, once = false }: GifOptions): GifWriter {
  const format: GifFormat = transparent ? 'rgba4444' : 'rgb565';
  const gif = gifenc.GIFEncoder();
  const delay = Math.round(1000 / fps);
  const likeness = scene ? IN_SCENE : USUAL;
  let draw: ((data: Uint8Array) => Uint8Array) | undefined;
  let palette: GifColor[] | undefined;
  let coverage: Coverage | undefined;
  let shared = true;
  let clear = -1;
  let count = 0;
  return {
    add(frame) {
      const data = rgbaBytes(frame.data);
      if (!palette || !coverage?.holds(data)) {
        shared = palette === undefined;
        palette = gifenc.quantize(data, 256, transparent ? { format, oneBitAlpha: true } : { format });
        clear = transparent ? palette.findIndex((c) => c[3] === 0) : -1;
        coverage = new Coverage(palette, clear >= 0, data, likeness);
        if (scene) draw = drawerOf(palette, clear, likeness);
      }
      gif.writeFrame(draw?.(data) ?? gifenc.applyPalette(data, palette, format), frame.width, frame.height, {
        ...(count === 0 || !shared ? { palette } : {}),
        ...(count === 0 ? { repeat: once ? -1 : 0 } : {}),
        delay,
        ...(clear >= 0 ? { transparent: true, transparentIndex: clear, dispose: 2 } : {}),
      });
      count++;
    },
    finish() {
      if (count === 0) throw new Error(serverTexts().export.noGifFrames);
      gif.finish();
      return gif.bytes();
    },
  };
}

/** A GIF of the frames; transparent ones keep 1-bit alpha. */
export function encodeGif(frames: readonly Rgba[], fps: number, transparent: boolean, play: ScenePlay = {}): Uint8Array {
  const writer = createGif({ fps, transparent, ...play });
  for (const frame of frames) writer.add(frame);
  return writer.finish();
}
