import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import type { ExportFormat } from '../../api/schemas';
import { drawing } from '../../drawing/index';
import { fontFaceCss } from './fonts';
import type { MotionFormat } from './motion.worker';
import { imagePdf } from './pdf';
import { rasterize, type Finish, type PaintOptions, type Painted } from './raster';
import { sheetImage } from './sheet-image';
import { exportSvg } from './svg';
import type { ExportOutcome, ExportScale, LocalExport } from './types';

export type { ExportOutcome, LocalExport } from './types';
export { documentFile } from './text';

const MOTION_FORMATS: ReadonlySet<ExportFormat> = new Set<MotionFormat>(['gif', 'webp-animated', 'webm', 'mp4']);
const SCALES: Record<ExportScale, readonly ExportScale[]> = { 3: [3, 2, 1], 2: [2, 1], 1: [1] };
const PDF_SCALE: ExportScale = 3;

export const isMotionFormat = (format: ExportFormat): format is MotionFormat => MOTION_FORMATS.has(format);

function scaleOf(value: number | undefined): ExportScale {
  return value === 1 || value === 2 || value === 3 ? value : 2;
}

function abortError(): Error {
  return new DOMException('The operation was aborted.', 'AbortError');
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw abortError();
}

/** True for the errors a browser raises when a canvas is larger than it can make. */
function isSizeError(err: unknown): boolean {
  return err instanceof Error && /size|too (large|big)|exceed|dimension|alloc/i.test(err.message);
}

async function paintOne<T>(image: HTMLImageElement, width: number, height: number, transparent: boolean, finish: Finish<T>): Promise<T | null> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    if (!transparent) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(image, 0, 0, width, height);
    return await finish(canvas, ctx, width, height);
  } catch (err) {
    if (isSizeError(err)) return null;
    throw err;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Paints `image` at the chosen scale, white behind unless transparent, and reads it with `finish`. When the browser
 * cannot make a canvas that large, it tries the next lower scale; at scale 1 it rejects with `tooLarge`.
 */
export async function paintScaled<T>(
  image: HTMLImageElement,
  width: number,
  height: number,
  options: PaintOptions,
  finish: Finish<T>,
  tooLarge: string,
): Promise<Painted<T>> {
  for (const scale of SCALES[options.scale]) {
    const value = await paintOne(image, width * scale, height * scale, options.transparent, finish);
    if (value !== null) return { value, scale };
  }
  throw new Error(tooLarge);
}

async function exportPdf(request: LocalExport): Promise<ExportOutcome> {
  const sheet = await drawing.sheet(
    {
      file: request.file,
      text: request.text,
      ...(request.page === undefined ? {} : { page: request.page }),
      format: 'pdf',
      options: request.options,
    },
    request.signal,
  );
  throwIfAborted(request.signal);
  const { image, width, height } = await sheetImage(sheet.html, await fontFaceCss());
  throwIfAborted(request.signal);
  const painted = await paintScaled(
    image,
    width,
    height,
    { scale: PDF_SCALE, transparent: false },
    (_canvas, ctx, width, height) => ctx.getImageData(0, 0, width, height),
    panelTexts().export.imageTooLarge,
  );
  throwIfAborted(request.signal);
  const blob = await imagePdf(painted.value, width * painted.scale, height * painted.scale);
  return painted.scale === PDF_SCALE ? { blob } : { blob, scale: painted.scale };
}

async function exportRaster(request: LocalExport, format: 'png' | 'webp'): Promise<ExportOutcome> {
  const sheet = await drawing.sheet(
    {
      file: request.file,
      text: request.text,
      ...(request.page === undefined ? {} : { page: request.page }),
      format,
      options: request.options,
    },
    request.signal,
  );
  throwIfAborted(request.signal);
  return rasterize(sheet.html, {
    type: format,
    scale: scaleOf(request.options.scale),
    transparent: request.options.background === 'transparent',
    tooLarge: panelTexts().export.imageTooLarge,
  });
}

/** Exports a sheet locally in the formats the browser can make; motion formats still use the old route. */
export async function exportLocally(request: LocalExport): Promise<ExportOutcome> {
  if (isMotionFormat(request.format)) throw new Error(panelTexts().export.unsupportedFormat);
  let outcome: ExportOutcome;
  switch (request.format) {
    case 'svg':
    case 'svg-animated':
      outcome = await exportSvg(request);
      break;
    case 'png':
    case 'webp':
      outcome = await exportRaster(request, request.format);
      break;
    case 'pdf':
      outcome = await exportPdf(request);
      break;
    default:
      throw new Error(panelTexts().export.unsupportedFormat);
  }
  throwIfAborted(request.signal);
  request.onProgress?.(1);
  return outcome;
}
