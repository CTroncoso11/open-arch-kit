import { inflateSync } from 'node:zlib';
import type { CompareReply, PdfReply, WebpReply } from './check-export-page.js';

export const THEMES: readonly Theme[] = ['light', 'dark', 'print'];
export const EXTRA_EXAMPLES: readonly string[] = ['flow.json', 'er.json'];
export const DIFF_THRESHOLD = 90;
export const MIN_CONTENT = 100;
export const BUDGET: Record<EngineName, number> = { chromium: 0.01, firefox: 0.02, webkit: 0.02 };

const FULL_THEMES: readonly Theme[] = ['light', 'dark'];
const FULL_SCALES: readonly ExportScale[] = [1, 3];
const PDF_SCALE = 3;

export type Theme = 'light' | 'dark' | 'print';
export type Background = 'solid' | 'transparent';
export type EngineName = 'chromium' | 'firefox' | 'webkit';
export type ExportScale = 1 | 2 | 3;

export interface ComboSpec {
  key: string;
  example: string;
  theme: Theme;
  background: Background;
  scale: ExportScale;
}

export interface PngRow {
  engine: EngineName;
  key: string;
  example: string;
  theme: Theme;
  background: Background;
  scale: ExportScale;
  diffPercent: number;
  diffPixels: number;
  comparedPixels: number;
  localWidth: number;
  localHeight: number;
  serverWidth: number;
  serverHeight: number;
  msRaster: number;
  msCompare: number;
  failures: string[];
}

export interface WebpRow {
  engine: EngineName;
  key: string;
  example: string;
  background: Background;
  supported: boolean;
  reply?: WebpReply;
  failures: string[];
}

export interface PdfInfo {
  version: string;
  objectCount: number;
  widthPt: number;
  heightPt: number;
  widthPx: number;
  heightPx: number;
  imageLength: number;
  inflatedLength: number;
  rgb: Buffer;
}

export interface PdfRow {
  engine: EngineName;
  ms: number;
  bytes: number;
  reply?: PdfReply;
  info?: PdfInfo;
  diffPercent: number;
  diffPixels: number;
  comparedPixels: number;
  serverWidth: number;
  serverHeight: number;
  failures: string[];
}

export interface ServerImage {
  width: number;
  height: number;
  data: Uint8Array;
}

export function comboKey(example: string, theme: Theme, scale: ExportScale, background: Background): string {
  return `${example}|${theme}|${scale}|${background}`;
}

/** The full light/dark matrix and one print sheet for every example, and every theme, background and scale for the smaller set. */
export function comboPlan(exampleNames: readonly string[]): ComboSpec[] {
  const combos: ComboSpec[] = [];
  const seen = new Set<string>();
  const add = (example: string, theme: Theme, scale: ExportScale, background: Background): void => {
    const key = comboKey(example, theme, scale, background);
    if (seen.has(key)) return;
    seen.add(key);
    combos.push({ key, example, theme, background, scale });
  };
  for (const example of exampleNames) {
    for (const theme of FULL_THEMES) {
      for (const scale of FULL_SCALES) add(example, theme, scale, 'solid');
    }
    add(example, 'light', 1, 'transparent');
    add(example, 'print', 2, 'solid');
  }
  const extra = new Set(EXTRA_EXAMPLES);
  for (const example of exampleNames) {
    if (!extra.has(example)) continue;
    for (const theme of THEMES) {
      for (const background of ['solid', 'transparent'] as const) {
        for (const scale of [1, 2, 3] as const) add(example, theme, scale, background);
      }
    }
  }
  return combos;
}

export function evaluateCompare(engine: EngineName, combo: ComboSpec, reply: CompareReply): PngRow {
  const failures: string[] = [];
  if (reply.mime !== 'image/png') failures.push(`format: browser returned ${reply.mime} instead of image/png`);
  if (reply.usedScale !== combo.scale) failures.push(`size: browser lowered scale ${combo.scale}x to ${reply.usedScale}x (canvas limit)`);
  const widthDelta = reply.local.width - reply.server.width;
  const heightDelta = reply.local.height - reply.server.height;
  const tolerance = combo.scale;
  if (Math.abs(widthDelta) > tolerance) {
    failures.push(
      `size: width ${reply.local.width}px vs server ${reply.server.width}px (${widthDelta}px, allowed ${tolerance}px = 1 CSS px × ${combo.scale}); cause: sheet width rounded differently (client ceil ${reply.local.width / reply.usedScale} CSS px × ${reply.usedScale} vs server screenshot ${reply.server.width}px)`,
    );
  }
  if (Math.abs(heightDelta) > tolerance) {
    failures.push(
      `size: height ${reply.local.height}px vs server ${reply.server.height}px (${heightDelta}px, allowed ${tolerance}px = 1 CSS px × ${combo.scale}); cause: sheet height rounded differently (client ceil ${reply.local.height / reply.usedScale} CSS px × ${reply.usedScale} vs server screenshot ${reply.server.height}px)`,
    );
  }
  const diffPercent = reply.comparedPixels > 0 ? reply.diffPixels / reply.comparedPixels : 1;
  const budget = BUDGET[engine];
  if (diffPercent > budget) {
    failures.push(
      `pixels: ${(diffPercent * 100).toFixed(2)}% differ > ${(budget * 100).toFixed(0)}% (${reply.diffPixels}/${reply.comparedPixels}, channel sum >${DIFF_THRESHOLD})`,
    );
  }
  if (reply.local.content < MIN_CONTENT) failures.push(`blank: local image has only ${reply.local.content} changed pixels`);
  if (reply.server.content < MIN_CONTENT) failures.push(`blank: server image has only ${reply.server.content} changed pixels`);
  if (combo.background === 'transparent') {
    if (reply.local.cornerAlpha !== 0 || reply.local.transparentPixels === 0) {
      failures.push(`transparency: local background is not transparent (corner alpha ${reply.local.cornerAlpha}, transparent pixels ${reply.local.transparentPixels})`);
    }
    if (reply.server.cornerAlpha !== 0 || reply.server.transparentPixels === 0) {
      failures.push(`transparency: server background is not transparent (corner alpha ${reply.server.cornerAlpha}, transparent pixels ${reply.server.transparentPixels})`);
    }
  } else {
    if (reply.local.cornerAlpha !== 255 || reply.local.transparentPixels !== 0) {
      failures.push(`background: local solid background is not opaque (corner alpha ${reply.local.cornerAlpha}, transparent pixels ${reply.local.transparentPixels})`);
    }
    if (reply.server.cornerAlpha !== 255 || reply.server.transparentPixels !== 0) {
      failures.push(`background: server solid background is not opaque (corner alpha ${reply.server.cornerAlpha}, transparent pixels ${reply.server.transparentPixels})`);
    }
  }
  return {
    engine,
    key: combo.key,
    example: combo.example,
    theme: combo.theme,
    background: combo.background,
    scale: combo.scale,
    diffPercent,
    diffPixels: reply.diffPixels,
    comparedPixels: reply.comparedPixels,
    localWidth: reply.local.width,
    localHeight: reply.local.height,
    serverWidth: reply.server.width,
    serverHeight: reply.server.height,
    msRaster: reply.msRaster,
    msCompare: reply.msCompare,
    failures,
  };
}

export function errorPngRow(engine: EngineName, combo: ComboSpec, message: string): PngRow {
  return {
    engine,
    key: combo.key,
    example: combo.example,
    theme: combo.theme,
    background: combo.background,
    scale: combo.scale,
    diffPercent: 1,
    diffPixels: 0,
    comparedPixels: 0,
    localWidth: 0,
    localHeight: 0,
    serverWidth: 0,
    serverHeight: 0,
    msRaster: 0,
    msCompare: 0,
    failures: [`error: ${message}`],
  };
}

export function evaluateWebp(
  engine: { name: EngineName; formats: readonly string[] },
  row: { key: string; example: string; background: Background },
  reply: WebpReply,
): WebpRow {
  const failures: string[] = [];
  if (!reply.supported) {
    if (engine.formats.includes('webp')) {
      failures.push(`support: supportedFormats() includes webp, but the canvas wrote ${reply.mime} instead of image/webp`);
    }
    return { engine: engine.name, key: row.key, example: row.example, background: row.background, supported: false, reply, failures };
  }
  if (!engine.formats.includes('webp')) {
    failures.push(`support: supportedFormats() does not include webp, but the canvas wrote ${reply.mime}`);
  }
  if (reply.mime !== 'image/webp') failures.push(`format: browser returned ${reply.mime} instead of image/webp`);
  if (reply.pngWidth !== reply.webpWidth || reply.pngHeight !== reply.webpHeight) {
    failures.push(`size: WebP ${reply.webpWidth}x${reply.webpHeight} vs PNG ${reply.pngWidth}x${reply.pngHeight}`);
  }
  if (reply.differingPixels !== 0) {
    failures.push(
      `pixels: WebP differs from PNG composed on white in ${reply.differingPixels}/${reply.totalPixels} px (alpha differs in ${reply.differentAlphaPixels} px, ${reply.differentOpaquePixels} opaque px differ, max composed RGB delta ${reply.maxChannelDelta}, max alpha delta ${reply.maxAlphaDelta})`,
    );
  }
  if (reply.differentAlphaPixels !== 0) {
    failures.push(`alpha: WebP alpha differs from PNG in ${reply.differentAlphaPixels}/${reply.totalPixels} px (max alpha delta ${reply.maxAlphaDelta})`);
  }
  if (reply.totalPixels === 0) failures.push('pixels: WebP comparison has no pixels');
  return { engine: engine.name, key: row.key, example: row.example, background: row.background, supported: true, reply, failures };
}

export function parsePdf(bytes: Buffer): PdfInfo {
  const text = bytes.toString('latin1');
  if (!text.startsWith('%PDF-1.')) throw new Error('file does not start with %PDF-1.');
  const version = text.slice(0, 8);
  const endMatch = /startxref\n(\d+)\n%%EOF\n$/.exec(text);
  if (!endMatch?.[1]) throw new Error('missing startxref/%%EOF at the end');
  const xrefOffset = Number(endMatch[1]);
  if (text.slice(xrefOffset, xrefOffset + 4) !== 'xref') throw new Error('startxref does not point to xref');
  const lines = text.slice(xrefOffset).split('\n');
  if (lines[0] !== 'xref') throw new Error('missing xref header');
  const header = /^0 (\d+)$/.exec(lines[1] ?? '');
  const size = Number(header?.[1]);
  if (!Number.isInteger(size) || size < 2) throw new Error('missing xref size');
  if (lines[2] !== '0000000000 65535 f ') throw new Error('missing free xref entry');
  const offsets = [0];
  for (let n = 1; n < size; n++) {
    const line = lines[2 + n] ?? '';
    if (line.slice(10) !== ' 00000 n ') throw new Error(`xref entry ${n} is not in use`);
    const offsetText = line.slice(0, 10);
    const offset = Number(offsetText);
    if (!Number.isInteger(offset) || offsetText !== String(offset).padStart(10, '0')) throw new Error(`xref entry ${n} has a bad offset`);
    if (text.slice(offset, offset + `${n} 0 obj`.length) !== `${n} 0 obj`) {
      throw new Error(`xref entry ${n} points to wrong bytes at ${offset}`);
    }
    offsets.push(offset);
  }
  const trailerAt = 2 + size;
  if (lines[trailerAt] !== 'trailer') throw new Error('missing trailer');
  if (lines[trailerAt + 1] !== `<< /Size ${size} /Root 1 0 R >>`) throw new Error('unexpected trailer dictionary');
  if (lines[trailerAt + 3] !== String(xrefOffset)) throw new Error('startxref number does not match');
  if (lines[trailerAt + 2] !== 'startxref') throw new Error('missing startxref keyword');
  if (size !== 6) throw new Error(`expected 6 xref entries and found ${size}`);
  const object = (id: number): string => {
    const start = offsets[id];
    if (start === undefined) throw new Error(`missing object ${id}`);
    const next = offsets[id + 1] ?? xrefOffset;
    return text.slice(start, next);
  };
  const pages = object(2);
  if (!pages.includes('/Kids [3 0 R]') || !pages.includes('/Count 1')) throw new Error('pages object is not one page');
  if (text.match(/\/Type \/Page\b/g)?.length !== 1) throw new Error('PDF does not have exactly one page');
  const page = object(3);
  if (!page.includes('/Type /Page') || !page.includes('/Contents 5 0 R')) throw new Error('page object is incomplete');
  const media = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(page);
  if (!media?.[1] || !media[2]) throw new Error('page has no MediaBox');
  const widthPt = Number(media[1]);
  const heightPt = Number(media[2]);
  if (!Number.isFinite(widthPt) || !Number.isFinite(heightPt) || widthPt <= 0 || heightPt <= 0) throw new Error('bad MediaBox size');
  const image = object(4);
  const streamAt = image.indexOf('stream\n');
  if (streamAt < 0) throw new Error('image object has no stream');
  const headerText = image.slice(0, streamAt);
  if (!headerText.includes('/Type /XObject') || !headerText.includes('/Subtype /Image')) throw new Error('object 4 is not an image XObject');
  if (!headerText.includes('/ColorSpace /DeviceRGB') || !headerText.includes('/BitsPerComponent 8')) throw new Error('image is not 8-bit RGB');
  if (!headerText.includes('/Filter /FlateDecode')) throw new Error('image is not FlateDecode');
  const width = Number(/\/Width (\d+)/.exec(headerText)?.[1]);
  const height = Number(/\/Height (\d+)/.exec(headerText)?.[1]);
  const imageLength = Number(/\/Length (\d+)/.exec(headerText)?.[1]);
  if (!Number.isInteger(width) || !Number.isInteger(height) || !Number.isInteger(imageLength)) throw new Error('bad image dictionary');
  const streamStart = (offsets[4] ?? 0) + streamAt + 'stream\n'.length;
  const compressed = bytes.subarray(streamStart, streamStart + imageLength);
  if (compressed.length !== imageLength) throw new Error('image stream is shorter than its Length');
  if (bytes.toString('latin1', streamStart + imageLength, streamStart + imageLength + 10) !== '\nendstream') throw new Error('image stream length does not end at endstream');
  let inflated: Buffer;
  try {
    inflated = inflateSync(compressed);
  } catch (err) {
    throw new Error(`image stream does not inflate: ${err instanceof Error ? err.message : String(err)}`);
  }
  const content = object(5);
  const contentAt = content.indexOf('stream\n');
  if (contentAt < 0) throw new Error('content object has no stream');
  const contentHeader = content.slice(0, contentAt);
  const contentLength = Number(/\/Length (\d+)/.exec(contentHeader)?.[1]);
  if (!Number.isInteger(contentLength)) throw new Error('content stream has no Length');
  const contentStart = contentAt + 'stream\n'.length;
  const contentText = content.slice(contentStart, contentStart + contentLength);
  if (!contentText.startsWith('q\n') || !contentText.includes('/Im0 Do') || !contentText.trimEnd().endsWith('Q')) {
    throw new Error('content stream does not draw the image');
  }
  return {
    version,
    objectCount: size - 1,
    widthPt,
    heightPt,
    widthPx: width,
    heightPx: height,
    imageLength,
    inflatedLength: inflated.length,
    rgb: inflated,
  };
}

function comparePixelsToServer(info: PdfInfo, server: ServerImage): { diffPixels: number; comparedPixels: number } {
  const width = Math.min(info.widthPx, server.width);
  const height = Math.min(info.heightPx, server.height);
  let diffPixels = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const pdfAt = (y * info.widthPx + x) * 3;
      const pngAt = (y * server.width + x) * 4;
      const r = server.data[pngAt] ?? 0;
      const g = server.data[pngAt + 1] ?? 0;
      const b = server.data[pngAt + 2] ?? 0;
      const a = server.data[pngAt + 3] ?? 255;
      const white = 255 * (255 - a);
      const sr = Math.round((r * a + white) / 255);
      const sg = Math.round((g * a + white) / 255);
      const sb = Math.round((b * a + white) / 255);
      const difference =
        Math.abs((info.rgb[pdfAt] ?? 0) - sr) +
        Math.abs((info.rgb[pdfAt + 1] ?? 0) - sg) +
        Math.abs((info.rgb[pdfAt + 2] ?? 0) - sb);
      if (difference > DIFF_THRESHOLD) diffPixels++;
    }
  }
  return { diffPixels, comparedPixels: width * height };
}

export function evaluatePdf(
  engine: EngineName,
  reply: PdfReply,
  bytes: Buffer,
  ms: number,
  server: ServerImage,
): PdfRow {
  const failures: string[] = [];
  let info: PdfInfo | undefined;
  let diffPixels = 0;
  let comparedPixels = 0;
  let diffPercent = 1;
  if (reply.mime !== 'application/pdf') failures.push(`format: browser returned ${reply.mime} instead of application/pdf`);
  if (reply.usedScale !== PDF_SCALE) failures.push(`size: PDF exported at scale ${reply.usedScale} instead of ${PDF_SCALE}`);
  try {
    info = parsePdf(bytes);
    const widthDelta = info.widthPx - server.width;
    const heightDelta = info.heightPx - server.height;
    const tolerance = PDF_SCALE;
    if (Math.abs(widthDelta) > tolerance) {
      failures.push(
        `size: PDF image width ${info.widthPx}px vs server PNG ${server.width}px (${widthDelta}px, allowed ${tolerance}px = 1 CSS px × ${PDF_SCALE})`,
      );
    }
    if (Math.abs(heightDelta) > tolerance) {
      failures.push(
        `size: PDF image height ${info.heightPx}px vs server PNG ${server.height}px (${heightDelta}px, allowed ${tolerance}px = 1 CSS px × ${PDF_SCALE})`,
      );
    }
    const expectedWidthPt = info.widthPx * 0.75;
    const expectedHeightPt = info.heightPx * 0.75;
    if (Math.abs(info.widthPt - expectedWidthPt) > 0.001 || Math.abs(info.heightPt - expectedHeightPt) > 0.001) {
      failures.push(
        `page: MediaBox ${info.widthPt}x${info.heightPt} pt vs image ${expectedWidthPt}x${expectedHeightPt} pt (${info.widthPx}x${info.heightPx} px × 0.75)`,
      );
    }
    const expectedInflated = info.widthPx * info.heightPx * 3;
    if (info.inflatedLength !== expectedInflated) {
      failures.push(`image: inflated stream is ${info.inflatedLength} B vs expected ${expectedInflated} B (${info.widthPx}x${info.heightPx}x3)`);
    }
    const compared = comparePixelsToServer(info, server);
    diffPixels = compared.diffPixels;
    comparedPixels = compared.comparedPixels;
    diffPercent = comparedPixels > 0 ? diffPixels / comparedPixels : 1;
    const budget = BUDGET[engine];
    if (diffPercent > budget) {
      failures.push(
        `pixels: PDF image differs from server PNG in ${(diffPercent * 100).toFixed(2)}% > ${(budget * 100).toFixed(0)}% (${diffPixels}/${comparedPixels}, channel sum >${DIFF_THRESHOLD})`,
      );
    }
  } catch (err) {
    failures.push(`parse: ${err instanceof Error ? err.message : String(err)}`);
  }
  return {
    engine,
    ms,
    bytes: bytes.length,
    reply,
    ...(info === undefined ? {} : { info }),
    diffPercent,
    diffPixels,
    comparedPixels,
    serverWidth: server.width,
    serverHeight: server.height,
    failures,
  };
}
