import { exportLocally } from '../web/src/export/local/index';
import { rasterize } from '../web/src/export/local/raster';
import { supportedFormats } from '../web/src/export/local/support';
import type { ExportScale } from '../web/src/export/local/types';
import type { ExportOptions } from '../src/export-options';
import { lastSheetRequest, setLabSheetHtml } from './check-export-lab-drawing';
import { seenDifference, webpDifference } from './check-export-pixels';

export interface CompareInput {
  html: string;
  scale: ExportScale;
  transparent: boolean;
  serverUrl: string;
  wantPng?: boolean;
}

export interface ImageStats {
  width: number;
  height: number;
  content: number;
  transparentPixels: number;
  semiTransparentPixels: number;
  cornerAlpha: number;
}

export interface CompareReply {
  mime: string;
  usedScale: ExportScale;
  msRaster: number;
  msCompare: number;
  local: ImageStats;
  server: ImageStats;
  diffPixels: number;
  comparedPixels: number;
  localPngBase64?: string;
}

export interface WebpInput {
  html: string;
  scale: ExportScale;
  transparent: boolean;
}

export interface WebpReply {
  supported: boolean;
  mime: string;
  pngWidth: number;
  pngHeight: number;
  webpWidth: number;
  webpHeight: number;
  differingPixels: number;
  totalPixels: number;
  differentAlphaPixels: number;
  differentOpaquePixels: number;
  maxChannelDelta: number;
  maxAlphaDelta: number;
  ms: number;
}

export interface PdfInput {
  html: string;
  options: ExportOptions;
}

export interface PdfReply {
  base64: string;
  mime: string;
  usedScale: ExportScale;
  ms: number;
}

export interface InkMetrics {
  width: number;
  height: number;
  ink: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  inkWidth: number;
  inkHeight: number;
}

export interface LetterCheck {
  lato: InkMetrics;
  system: InkMetrics;
  differingPixels: number;
  totalPixels: number;
  ms: number;
}

export interface ExportLabApi {
  compare(input: CompareInput): Promise<CompareReply>;
  webp(input: WebpInput): Promise<WebpReply>;
  makePdf(input: PdfInput): Promise<PdfReply>;
  compareLetters(latoHtml: string, systemHtml: string): Promise<LetterCheck>;
  formats(): Promise<string[]>;
}

const DIFF_THRESHOLD = 90;
const INK_LUMINANCE = 128;
const TOO_LARGE = 'the sheet is too large to draw';

async function blobBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

async function decodeBlob(blob: Blob): Promise<ImageData> {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('the canvas has no 2d context');
    ctx.drawImage(bitmap, 0, 0);
    return ctx.getImageData(0, 0, bitmap.width, bitmap.height);
  } finally {
    bitmap.close();
    canvas.width = 0;
    canvas.height = 0;
  }
}

function statsOf(image: ImageData): ImageStats {
  const { width, height, data } = image;
  const pixels = new Uint32Array(data.buffer, data.byteOffset, width * height);
  const background = pixels[0] ?? 0;
  const backgroundR = background & 255;
  const backgroundG = (background >>> 8) & 255;
  const backgroundB = (background >>> 16) & 255;
  const backgroundA = (background >>> 24) & 255;
  let content = 0;
  let transparentPixels = 0;
  let semiTransparentPixels = 0;
  for (let i = 0; i < pixels.length; i++) {
    const p = pixels[i] ?? 0;
    const r = p & 255;
    const g = (p >>> 8) & 255;
    const b = (p >>> 16) & 255;
    const a = (p >>> 24) & 255;
    if (a === 0) transparentPixels++;
    else if (a < 255) semiTransparentPixels++;
    if (
      Math.abs(r - backgroundR) > 8 ||
      Math.abs(g - backgroundG) > 8 ||
      Math.abs(b - backgroundB) > 8 ||
      Math.abs(a - backgroundA) > 8
    ) {
      content++;
    }
  }
  return { width, height, content, transparentPixels, semiTransparentPixels, cornerAlpha: backgroundA };
}

function comparePixels(a: ImageData, b: ImageData): { diffPixels: number; comparedPixels: number } {
  const width = Math.min(a.width, b.width);
  const height = Math.min(a.height, b.height);
  const a32 = new Uint32Array(a.data.buffer, a.data.byteOffset, a.width * a.height);
  const b32 = new Uint32Array(b.data.buffer, b.data.byteOffset, b.width * b.height);
  let diffPixels = 0;
  for (let y = 0; y < height; y++) {
    let ai = y * a.width;
    let bi = y * b.width;
    for (let x = 0; x < width; x++, ai++, bi++) {
      const [p, q] = [a32[ai] ?? 0, b32[bi] ?? 0];
      if (p !== q && seenDifference(p, q) > DIFF_THRESHOLD) diffPixels++;
    }
  }
  return { diffPixels, comparedPixels: width * height };
}

async function compare(input: CompareInput): Promise<CompareReply> {
  const rasterStarted = performance.now();
  const out = await rasterize(input.html, {
    type: 'png',
    scale: input.scale,
    transparent: input.transparent,
    tooLarge: TOO_LARGE,
  });
  const msRaster = performance.now() - rasterStarted;
  const usedScale = out.scale ?? input.scale;
  let localPngBase64: string | undefined;
  if (input.wantPng === true) localPngBase64 = await blobBase64(out.blob);
  const response = await fetch(input.serverUrl);
  if (!response.ok) throw new Error(`the server reference answered ${response.status}`);
  const serverBlob = await response.blob();
  const compareStarted = performance.now();
  const local = await decodeBlob(out.blob);
  const server = await decodeBlob(serverBlob);
  const localStats = statsOf(local);
  const serverStats = statsOf(server);
  const { diffPixels, comparedPixels } = comparePixels(local, server);
  const msCompare = performance.now() - compareStarted;
  return {
    mime: out.blob.type,
    usedScale,
    msRaster,
    msCompare,
    local: localStats,
    server: serverStats,
    diffPixels,
    comparedPixels,
    ...(localPngBase64 === undefined ? {} : { localPngBase64 }),
  };
}

async function webp(input: WebpInput): Promise<WebpReply> {
  const started = performance.now();
  const png = await rasterize(input.html, {
    type: 'png',
    scale: input.scale,
    transparent: input.transparent,
    tooLarge: TOO_LARGE,
  });
  const other = await rasterize(input.html, {
    type: 'webp',
    scale: input.scale,
    transparent: input.transparent,
    tooLarge: TOO_LARGE,
  });
  const mime = other.blob.type;
  if (mime !== 'image/webp') {
    return {
      supported: false,
      mime,
      pngWidth: 0,
      pngHeight: 0,
      webpWidth: 0,
      webpHeight: 0,
      differingPixels: 0,
      totalPixels: 0,
      differentAlphaPixels: 0,
      differentOpaquePixels: 0,
      maxChannelDelta: 0,
      maxAlphaDelta: 0,
      ms: performance.now() - started,
    };
  }
  const a = await decodeBlob(png.blob);
  const b = await decodeBlob(other.blob);
  const width = Math.min(a.width, b.width);
  const height = Math.min(a.height, b.height);
  const a32 = new Uint32Array(a.data.buffer, a.data.byteOffset, a.width * a.height);
  const b32 = new Uint32Array(b.data.buffer, b.data.byteOffset, b.width * b.height);
  let differingPixels = 0;
  let differentAlphaPixels = 0;
  let differentOpaquePixels = 0;
  let maxChannelDelta = 0;
  let maxAlphaDelta = 0;
  for (let y = 0; y < height; y++) {
    let ai = y * a.width;
    let bi = y * b.width;
    for (let x = 0; x < width; x++, ai++, bi++) {
      const p = a32[ai] ?? 0;
      const q = b32[bi] ?? 0;
      const composedDelta = webpDifference(p, q);
      if (composedDelta > 0) {
        differingPixels++;
        if (composedDelta > maxChannelDelta) maxChannelDelta = composedDelta;
      }
      if (p === q) continue;
      const pAlpha = (p >>> 24) & 255;
      const qAlpha = (q >>> 24) & 255;
      if (pAlpha !== qAlpha) {
        differentAlphaPixels++;
        const alphaDelta = Math.abs(pAlpha - qAlpha);
        if (alphaDelta > maxAlphaDelta) maxAlphaDelta = alphaDelta;
      } else if (pAlpha === 255) {
        differentOpaquePixels++;
      }
    }
  }
  return {
    supported: true,
    mime,
    pngWidth: a.width,
    pngHeight: a.height,
    webpWidth: b.width,
    webpHeight: b.height,
    differingPixels,
    totalPixels: width * height,
    differentAlphaPixels,
    differentOpaquePixels,
    maxChannelDelta,
    maxAlphaDelta,
    ms: performance.now() - started,
  };
}

async function makePdf(input: PdfInput): Promise<PdfReply> {
  const started = performance.now();
  setLabSheetHtml(input.html);
  const out = await exportLocally({
    file: 'flow.json',
    text: '',
    format: 'pdf',
    options: input.options,
  });
  const request = lastSheetRequest();
  if (request?.format !== 'pdf') throw new Error('exportLocally did not request a PDF sheet from the drawing worker');
  if (
    request.options.theme !== input.options.theme ||
    request.options.background !== input.options.background ||
    request.options.scale !== input.options.scale
  ) {
    throw new Error('exportLocally did not pass the export options to the drawing worker');
  }
  const usedScale: ExportScale = out.scale ?? 3;
  return {
    base64: await blobBase64(out.blob),
    mime: out.blob.type,
    usedScale,
    ms: performance.now() - started,
  };
}

function inkOf(image: ImageData): InkMetrics {
  const { width, height, data } = image;
  let ink = 0;
  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const luminance = ((data[i] ?? 255) + (data[i + 1] ?? 255) + (data[i + 2] ?? 255)) / 3;
      if (luminance >= INK_LUMINANCE) continue;
      ink++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (ink === 0) return { width, height, ink, minX: 0, maxX: -1, minY: 0, maxY: -1, inkWidth: 0, inkHeight: 0 };
  return { width, height, ink, minX, maxX, minY, maxY, inkWidth: maxX - minX + 1, inkHeight: maxY - minY + 1 };
}

async function inkImage(html: string): Promise<{ metrics: InkMetrics; pixels: ImageData }> {
  const out = await rasterize(html, { type: 'png', scale: 1, transparent: false, tooLarge: TOO_LARGE });
  const pixels = await decodeBlob(out.blob);
  return { metrics: inkOf(pixels), pixels };
}

async function compareLetters(latoHtml: string, systemHtml: string): Promise<LetterCheck> {
  const started = performance.now();
  const lato = await inkImage(latoHtml);
  const system = await inkImage(systemHtml);
  const { diffPixels, comparedPixels } = comparePixels(lato.pixels, system.pixels);
  return {
    lato: lato.metrics,
    system: system.metrics,
    differingPixels: diffPixels,
    totalPixels: comparedPixels,
    ms: performance.now() - started,
  };
}

async function formats(): Promise<string[]> {
  return Array.from(await supportedFormats(), (format) => String(format));
}

const api: ExportLabApi = { compare, webp, makePdf, compareLetters, formats };

(globalThis as { __oakExport?: ExportLabApi }).__oakExport = api;
