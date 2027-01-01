import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import * as Effect from 'effect/Effect';
import type { Browser, KeyInput, Page } from 'puppeteer-core';
import { z } from 'zod';
import { filesTexts } from './i18n/files.js';
import { attempt, closeQuietly, isTransient, messageOf, OutsideFailure } from './effects.js';
import type { VideoChunk } from './live-motion.js';
import { frameTimes, type FrameLoop } from 'oak-format/engine/motion-encode/loop.js';
import { I420_FRAME, i420Of } from './motion-encode/yuv.js';

const CANDIDATES = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter((p): p is string => typeof p === 'string' && p.length > 0);

/** puppeteer is loaded with the first browser: most commands, and an MCP server that only edits, never open one. */
const launch = (executablePath: string): Effect.Effect<Browser, OutsideFailure> =>
  attempt(async () => (await import('puppeteer-core')).default.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-gpu'] }));

/** The first installed browser that starts: when one is there but does not start, the next one takes its place. */
export const launchFirst = <A>(paths: readonly string[], start: (path: string) => Effect.Effect<A, OutsideFailure>): Effect.Effect<A, OutsideFailure> =>
  paths.length === 0
    ? Effect.fail(new OutsideFailure({ message: filesTexts().noBrowser, transient: false }))
    : Effect.firstSuccessOf(paths.map(start)).pipe(Effect.mapError((e) => new OutsideFailure({ message: e.message, transient: true, cause: e })));

let shared: Promise<Browser> | undefined;
/** Browsers closed by `closeBrowser`: work cut short by that is not tried again. */
const dismissed = new WeakSet<Browser>();

/** The browser every export shares. One that failed to start or went away is forgotten, so the next call starts another. */
export function browser(): Promise<Browser> {
  if (shared) return shared;
  const forget = (): void => {
    if (shared === starting) shared = undefined;
  };
  const starting = Effect.runPromise(launchFirst(CANDIDATES.filter((p) => existsSync(p)), launch)).then((b) => {
    b.once('disconnected', forget);
    return b;
  });
  starting.catch(forget);
  shared = starting;
  return starting;
}

export async function closeBrowser(): Promise<void> {
  const closing = shared;
  shared = undefined;
  const b = await closing?.catch(() => undefined);
  if (!b) return;
  dismissed.add(b);
  await b.close();
}

const LOST_BROWSER = new Set(['TargetCloseError', 'ConnectionClosedError']);

/** Runs `work` in a new page. A page or a browser that dies halfway is transient; an error of the work itself is not. */
const inPage = <A>(work: (page: Page) => Promise<A>): Effect.Effect<A, OutsideFailure> =>
  Effect.gen(function* () {
    const b = yield* attempt(browser);
    const lost = (e: unknown): boolean => !dismissed.has(b) && (!b.connected || isTransient(e) || (e instanceof Error && LOST_BROWSER.has(e.name)));
    const failed = (e: unknown): OutsideFailure => new OutsideFailure({ message: messageOf(e), transient: lost(e), cause: e });
    return yield* Effect.acquireUseRelease(
      Effect.tryPromise({ try: () => b.newPage(), catch: failed }),
      (page) =>
        Effect.raceFirst(
          Effect.tryPromise({ try: () => work(page), catch: failed }),
          Effect.callback<never, OutsideFailure>((resume) => {
            page.once('error', (e) => resume(Effect.fail(new OutsideFailure({ message: messageOf(e), transient: true, cause: e }))));
          }),
        ),
      (page) => closeQuietly(() => page.close()),
    );
  });

/** Runs `work` in a page of the shared browser, once more in a new one if that dies. The work must be repeatable. */
export const withPage = <A>(work: (page: Page) => Promise<A>): Promise<A> => Effect.runPromise(inPage(work).pipe(Effect.retry({ times: 1, while: isTransient })));

/** Runs `work` in a page with the URL of a temporary file that holds `html`, and takes the file away at the end. */
export async function withStage<A>(html: string, work: (page: Page, url: string) => Promise<A>): Promise<A> {
  const file = join(tmpdir(), `open-arch-kit-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.html`);
  writeFileSync(file, html);
  try {
    return await withPage((page) => work(page, pathToFileURL(file).href));
  } finally {
    rmSync(file, { force: true });
  }
}

/** WebP screenshots use quality 100, which Chrome writes as lossless VP8L: sharp text and flat colors. */
export type ImageType = 'png' | 'webp';

const shot = (type: ImageType, transparent: boolean): { type: ImageType; quality?: number; omitBackground: boolean } => ({
  type,
  ...(type === 'webp' ? { quality: 100 } : {}),
  omitBackground: transparent,
});

export interface PngOptions {
  /** Default png. */
  type?: ImageType;
  selector?: string;
  width?: number;
  height?: number;
  scale?: number;
  /** Keeps the page's transparent areas transparent in the PNG. */
  transparent?: boolean;
}

export interface UrlPngOptions extends PngOptions {
  /** Waits for this selector before the capture; the page may keep connections open (SSE). */
  waitFor?: string;
  /** Extra wait after load, for content that paints late (iframes, transitions). */
  settleMs?: number;
  /** What the page finds in its cookies, such as the language of the panel. */
  cookies?: Readonly<Record<string, string>>;
  /** What the page is told of the system, such as its colour scheme. */
  media?: Readonly<Record<string, string>>;
  /** A shortcut to press once the page is ready: the keys held, then the last one. */
  press?: readonly KeyInput[];
  /** What to click, one after another, once the page is ready. */
  click?: readonly string[];
  /** Selectors to hide before the capture, such as local paths. */
  hide?: string[];
}

export function htmlToPng(html: string, outPath: string, opts: PngOptions = {}): Promise<Buffer> {
  return withStage(html, (page, url) => capture(page, url, outPath, opts));
}

export function urlToPng(url: string, outPath: string, opts: UrlPngOptions = {}): Promise<Buffer> {
  return withPage((page) => capture(page, url, outPath, opts));
}

async function capture(page: Page, url: string, outPath: string, opts: UrlPngOptions): Promise<Buffer> {
  await page.setViewport({ width: opts.width ?? 1600, height: opts.height ?? 1000, deviceScaleFactor: opts.scale ?? 2 });
  for (const [name, value] of Object.entries(opts.cookies ?? {})) await page.browserContext().setCookie({ name, value, domain: new URL(url).hostname, path: '/' });
  if (opts.media) await page.emulateMediaFeatures(Object.entries(opts.media).map(([name, value]) => ({ name, value })));
  await page.goto(url, { waitUntil: opts.waitFor ? 'load' : 'networkidle0', timeout: 30000 });
  if (opts.waitFor) await page.waitForSelector(opts.waitFor, { timeout: 30000 });
  for (const key of opts.press ?? []) await page.keyboard.down(key);
  for (const key of opts.press ?? []) await page.keyboard.up(key);
  for (const selector of opts.click ?? []) await (await page.waitForSelector(selector, { timeout: 10000 }))?.click();
  if (opts.settleMs) await new Promise((done) => setTimeout(done, opts.settleMs));
  if (opts.hide?.length) {
    await page.addStyleTag({ content: `${opts.hide.join(', ')} { visibility: hidden !important; }` });
  }
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  const target = opts.selector ? await page.$(opts.selector) : null;
  const options = shot(opts.type ?? 'png', opts.transparent ?? false);
  const buf = target ? await target.screenshot(options) : await page.screenshot({ ...options, fullPage: true });
  const out = Buffer.from(buf);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, out);
  return out;
}

export async function htmlToPdf(html: string, outPath: string, opts: { fitSelector?: string } = {}): Promise<void> {
  return withStage(html, async (page, url) => {
    await page.setViewport({ width: 1600, height: 1000 });
    await page.goto(url, { waitUntil: 'networkidle0', timeout: 60000 });
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    mkdirSync(dirname(outPath), { recursive: true });
    const fit = opts.fitSelector ? await page.$(opts.fitSelector) : null;
    const box = fit ? await fit.boundingBox() : null;
    if (box) {
      await page.addStyleTag({ content: `@page { size: ${Math.ceil(box.width)}px ${Math.ceil(box.height)}px; margin: 0 } html, body { margin: 0; padding: 0 }` });
      await page.pdf({ path: outPath, width: `${Math.ceil(box.width)}px`, height: `${Math.ceil(box.height) + 1}px`, printBackground: true, pageRanges: '1' });
      return;
    }
    await page.pdf({ path: outPath, preferCSSPageSize: true, printBackground: true });
  });
}

export interface FrameOptions extends FrameLoop {
  selector: string;
  scale: number;
  transparent: boolean;
  /** Default png. */
  type?: ImageType;
}

/** PNG (or WebP) frames of the page's CSS animations, sampled at exact times (animations paused and seeked, not filmed). */
export async function htmlToFrames(html: string, opts: FrameOptions): Promise<Buffer[]> {
  return withStage(html, async (page, url) => {
    await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: opts.scale });
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
    await page.goto(url, { waitUntil: 'networkidle0', timeout: 30000 });
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    const target = await page.$(opts.selector);
    if (!target) throw new Error(filesTexts().notOnPage(opts.selector));
    const frames: Buffer[] = [];
    for (const at of frameTimes(opts)) {
      await page.evaluate((ms: number) => {
        for (const a of document.getAnimations()) {
          a.pause();
          a.currentTime = ms;
        }
      }, at);
      frames.push(Buffer.from(await target.screenshot(shot(opts.type ?? 'png', opts.transparent))));
    }
    return frames;
  });
}

interface EncodedVideo {
  width: number;
  height: number;
  chunks: VideoChunk[];
}

/** Runs in the page as plain JS: bundlers that keep function names (tsx, vitest) would break a serialized TS callback. */
const VP8_ENCODER = `async (pngs, rate) => {
  const i420Of = ${i420Of.toString()};
  const toBase64 = (bytes) => {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  };
  const bitmap = async (b64) => createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
  if (typeof VideoEncoder === 'undefined') throw new Error('Este navegador no tiene WebCodecs (VideoEncoder).');
  const first = await bitmap(pngs[0]);
  const width = first.width + (first.width % 2);
  const height = first.height + (first.height % 2);
  const canvas = new OffscreenCanvas(first.width, first.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const chunks = [];
  let failure = '';
  const encoder = new VideoEncoder({
    output: (chunk) => {
      const bytes = new Uint8Array(chunk.byteLength);
      chunk.copyTo(bytes);
      chunks.push({ data: toBase64(bytes), timestamp: chunk.timestamp, key: chunk.type === 'key' });
    },
    error: (e) => { failure = e.message; },
  });
  encoder.configure({ codec: 'vp8', width, height, bitrate: 6000000, framerate: rate });
  for (let i = 0; i < pngs.length; i++) {
    const img = i === 0 ? first : await bitmap(pngs[i]);
    ctx.drawImage(img, 0, 0);
    img.close();
    const frame = new VideoFrame(i420Of(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height), { ...${JSON.stringify(I420_FRAME)}, codedWidth: width, codedHeight: height, timestamp: Math.round((i * 1e6) / rate), duration: Math.round(1e6 / rate) });
    encoder.encode(frame, { keyFrame: i % rate === 0 });
    frame.close();
  }
  await encoder.flush();
  encoder.close();
  if (failure) throw new Error(failure);
  return { width, height, chunks };
}`;

const EncodedSchema = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  chunks: z.array(z.object({ data: z.string(), timestamp: z.number(), key: z.boolean() })),
});

/** VP8 frames encoded by the browser's WebCodecs (no ffmpeg); sizes are rounded up to even numbers. */
export async function encodeVp8(frames: readonly Buffer[], fps: number): Promise<EncodedVideo> {
  if (frames.length === 0) throw new Error(filesTexts().noFrames);
  return withStage('<!doctype html><meta charset="utf-8"><title>vp8</title>', async (page, url) => {
    await page.goto(url, { waitUntil: 'load', timeout: 30000 });
    const pngs = JSON.stringify(frames.map((f) => f.toString('base64')));
    const out = EncodedSchema.parse(await page.evaluate(`(${VP8_ENCODER})(${pngs}, ${Math.round(fps)})`));
    return { width: out.width, height: out.height, chunks: out.chunks.map((c) => ({ data: Buffer.from(c.data, 'base64'), timestamp: c.timestamp, key: c.key })) };
  });
}
