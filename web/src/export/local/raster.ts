import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import type { ExportOutcome, ExportScale } from './types';
import { fontFaceCss } from './fonts';
import { paintScaled } from './index';
import { sheetImage } from './sheet-image';

/** An image made of pixels. */
export type RasterFormat = 'png' | 'webp';

export interface RasterOptions {
  type: RasterFormat;
  scale: ExportScale;
  transparent: boolean;
  /** Rejection text when even scale 1 cannot be made, already in the language of the interface. */
  tooLarge: string;
}

export interface PaintOptions {
  scale: ExportScale;
  transparent: boolean;
}

export interface Painted<T> {
  value: T;
  scale: ExportScale;
}

export type Finish<T> = (canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, width: number, height: number) => T | null | Promise<T | null>;

const MIME: Record<RasterFormat, string> = { png: 'image/png', webp: 'image/webp' };

function canvasBlob(canvas: HTMLCanvasElement, type: RasterFormat): Promise<Blob | null> {
  return new Promise((resolve) => {
    const quality = type === 'webp' ? 1 : undefined;
    canvas.toBlob((blob) => resolve(blob), MIME[type], quality);
  });
}

/**
 * Paints the sheet as PNG or WebP at the chosen scale, white behind unless transparent. When the browser cannot
 * make a canvas that large, it tries the next lower scale and reports it; at scale 1 it rejects with `tooLarge`.
 */
export async function rasterize(html: string, options: RasterOptions): Promise<ExportOutcome> {
  const { image, width, height } = await sheetImage(html, await fontFaceCss());
  const painted = await paintScaled(
    image,
    width,
    height,
    { scale: options.scale, transparent: options.transparent },
    async (canvas) => {
      const blob = await canvasBlob(canvas, options.type);
      if (!blob) return null;
      if (blob.type !== MIME[options.type]) throw new Error(panelTexts().export.unsupportedFormat);
      return blob;
    },
    options.tooLarge,
  );
  return painted.scale === options.scale ? { blob: painted.value } : { blob: painted.value, scale: painted.scale };
}
