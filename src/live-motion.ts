import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { exportTexts } from './i18n/export.js';
import { serverTexts } from 'oak-format/engine/i18n/server.js';
import { encodeGif as encodeGifFrames, type Rgba } from './motion-encode/gif.js';
import type { ScenePlay } from 'oak-format/engine/motion-encode/loop.js';
import { muxWebm as muxWebmBytes } from './motion-encode/webm.js';
import { muxWebp as muxWebpBytes, readWebp as readWebpBytes } from './motion-encode/webp.js';

export { MOTION, MOTION_MAX_FRAMES, MOTION_MIN_FPS } from 'oak-format/engine/motion-encode/loop.js';
export type { Rgba } from './motion-encode/gif.js';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

function unfilter(line: Uint8Array, prev: Uint8Array, bpp: number, filter: number): void {
  for (let i = 0; i < line.length; i++) {
    const left = i >= bpp ? (line[i - bpp] ?? 0) : 0;
    const up = prev[i] ?? 0;
    const upLeft = i >= bpp ? (prev[i - bpp] ?? 0) : 0;
    const add = filter === 1 ? left : filter === 2 ? up : filter === 3 ? (left + up) >> 1 : filter === 4 ? paeth(left, up, upLeft) : 0;
    line[i] = ((line[i] ?? 0) + add) & 0xff;
  }
}

/** Decodes the 8-bit RGB/RGBA, non-interlaced PNGs that headless Chrome writes. */
/** More points than any drawing that Oak captures. */
const MAX_PNG_PIXELS = 100_000_000;

export function decodePng(png: Buffer): Rgba {
  if (!png.subarray(0, 8).equals(PNG_SIGNATURE)) throw new Error(serverTexts().export.notPng);
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat: Buffer[] = [];
  for (let off = 8; off + 8 <= png.length; ) {
    const length = png.readUInt32BE(off);
    const type = png.toString('ascii', off + 4, off + 8);
    const data = png.subarray(off + 8, off + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      const [depth, color, , , interlace] = [data[8], data[9], data[10], data[11], data[12]];
      if (depth !== 8 || interlace !== 0 || (color !== 2 && color !== 6)) throw new Error(serverTexts().export.unsupportedPng);
      channels = color === 6 ? 4 : 3;
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + length;
  }
  const stride = width * channels;
  const size = (stride + 1) * height;
  if (size === 0 || width * height > MAX_PNG_PIXELS) throw new Error(exportTexts().largePng);
  const raw = inflateSync(Buffer.concat(idat), { maxOutputLength: size });
  if (raw.length < size) throw new Error(exportTexts().largePng);
  const out = new Uint8Array(width * height * 4);
  let prev = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const at = y * (stride + 1);
    const line = Uint8Array.from(raw.subarray(at + 1, at + 1 + stride));
    unfilter(line, prev, channels, raw[at] ?? 0);
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const i = x * channels;
      out[o] = line[i] ?? 0;
      out[o + 1] = line[i + 1] ?? 0;
      out[o + 2] = line[i + 2] ?? 0;
      out[o + 3] = channels === 4 ? (line[i + 3] ?? 0) : 255;
    }
    prev = line;
  }
  return { width, height, data: out };
}

/** A GIF of the PNG frames; transparent ones keep 1-bit alpha. */
export function encodeGif(frames: readonly Buffer[], fps: number, transparent: boolean, play?: ScenePlay): Buffer {
  return Buffer.from(encodeGifFrames(frames.map(decodePng), fps, transparent, play));
}

export interface VideoChunk {
  data: Buffer;
  /** Microseconds from the start. */
  timestamp: number;
  key: boolean;
}

/** A WebM (Matroska) file with one VP8 track: a cluster per key frame, durations in milliseconds. */
export function muxWebm(chunks: readonly VideoChunk[], width: number, height: number, durationMs: number): Buffer {
  return Buffer.from(muxWebmBytes(chunks, width, height, durationMs));
}

interface WebpImage {
  width: number;
  height: number;
  alpha: boolean;
  /** The ALPH/VP8/VP8L chunks, header included. */
  chunks: Buffer[];
}

/** The bitstream chunks and size of a still WebP, as Chrome screenshots write it. */
export function readWebp(file: Buffer): WebpImage {
  const image = readWebpBytes(file);
  return { width: image.width, height: image.height, alpha: image.alpha, chunks: image.chunks.map((chunk) => Buffer.from(chunk)) };
}

/** An animated WebP from still WebP frames: each frame replaces the last (no blending), so transparency stays clean. */
export function muxWebp(frames: readonly Buffer[], fps: number, play?: ScenePlay): Buffer {
  return Buffer.from(muxWebpBytes(frames, fps, play));
}

function run(cmd: string, args: readonly string[], input?: readonly Buffer[]): Promise<number> {
  return new Promise((ok) => {
    const child = spawn(cmd, args, { stdio: [input ? 'pipe' : 'ignore', 'ignore', 'ignore'], windowsHide: true });
    child.on('error', () => ok(-1));
    child.on('close', (code) => ok(code ?? -1));
    if (!child.stdin) return;
    child.stdin.on('error', () => undefined);
    for (const b of input ?? []) child.stdin.write(b);
    child.stdin.end();
  });
}

let ffmpeg: Promise<boolean> | undefined;

/** MP4 needs ffmpeg on the PATH; checked once per process. */
function hasFfmpeg(): Promise<boolean> {
  ffmpeg ??= run('ffmpeg', ['-hide_banner', '-version']).then((code) => code === 0);
  return ffmpeg;
}

/** H.264 MP4 from PNG frames, cropped to even sizes as yuv420p requires. */
export async function encodeMp4(frames: readonly Buffer[], fps: number, outPath: string): Promise<void> {
  if (!(await hasFfmpeg())) throw new Error(serverTexts().export.mp4NeedsFfmpeg);
  const args = ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'png', '-i', '-'];
  args.push('-vf', 'crop=trunc(iw/2)*2:trunc(ih/2)*2:0:0', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', outPath);
  const code = await run('ffmpeg', args, frames);
  if (code !== 0) throw new Error(serverTexts().export.ffmpegFailed(code));
}

export function writeWebm(chunks: readonly VideoChunk[], width: number, height: number, frames: number, fps: number, outPath: string): void {
  writeFileSync(outPath, muxWebm(chunks, width, height, (frames * 1000) / fps));
}
