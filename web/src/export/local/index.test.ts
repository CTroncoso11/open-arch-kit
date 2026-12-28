// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExportOutcome } from './types';

const sheetMock = vi.hoisted(() =>
  vi.fn<
    (request: { format: string; options: { scale?: number; background?: string; theme?: string } }, signal?: AbortSignal) => Promise<{
      kind: 'sheet';
      html: string;
      svg: string;
      name: string;
      loopMs: number;
    }>
  >(),
);
const rasterMock = vi.hoisted(() => vi.fn<(html: string, options: { type: string; scale: number; transparent: boolean; tooLarge: string }) => Promise<ExportOutcome>>());
const fontsMock = vi.hoisted(() => vi.fn(async () => 'FONT_CSS'));
const sheetImageMock = vi.hoisted(() => vi.fn<(html: string, css?: string) => Promise<{ image: HTMLImageElement; width: number; height: number }>>());
const pdfMock = vi.hoisted(() => vi.fn<(pixels: ImageData, width: number, height: number) => Promise<Blob>>());

vi.mock('../../drawing/index', () => ({ drawing: { sheet: sheetMock, preview: vi.fn(), convert: vi.fn(), start: vi.fn() } }));
vi.mock('./raster', () => ({ rasterize: rasterMock }));
vi.mock('./fonts', () => ({ fontFaceCss: fontsMock }));
vi.mock('./sheet-image', () => ({ sheetImage: sheetImageMock }));
vi.mock('./pdf', () => ({ imagePdf: pdfMock }));

const originalGetContext = HTMLCanvasElement.prototype.getContext;
const originalToBlob = HTMLCanvasElement.prototype.toBlob;

interface Ctx {
  fillStyle: string;
  fillRect: ReturnType<typeof vi.fn>;
  drawImage: ReturnType<typeof vi.fn>;
  getImageData: ReturnType<typeof vi.fn>;
}

let contexts: Array<{ ctx: Ctx; width: number; height: number }> = [];
let failSizeAt = 0;
let sizeAttempts = 0;

beforeEach(() => {
  contexts = [];
  failSizeAt = 0;
  sizeAttempts = 0;
  sheetMock.mockReset();
  sheetMock.mockResolvedValue({ kind: 'sheet', html: '<html>sheet</html>', svg: '<svg/>', name: 'plano', loopMs: 0 });
  rasterMock.mockReset();
  rasterMock.mockResolvedValue({ blob: new Blob(['png'], { type: 'image/png' }) });
  fontsMock.mockClear();
  sheetImageMock.mockReset();
  sheetImageMock.mockResolvedValue({ image: document.createElement('img'), width: 100, height: 50 });
  pdfMock.mockReset();
  pdfMock.mockResolvedValue(new Blob(['%PDF-1.4'], { type: 'application/pdf' }));
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value(this: HTMLCanvasElement, type: string) {
      if (type !== '2d') return null;
      const width = this.width;
      const height = this.height;
      const ctx: Ctx = {
        fillStyle: '',
        fillRect: vi.fn(),
        drawImage: vi.fn(),
        getImageData: vi.fn(() => {
          sizeAttempts += 1;
          if (sizeAttempts === failSizeAt) throw new Error('Maximum canvas size exceeded');
          return { data: new Uint8ClampedArray(width * height * 4), width, height, colorSpace: 'srgb' };
        }),
      };
      contexts.push({ ctx, width, height });
      return ctx;
    },
  });
  Object.defineProperty(HTMLCanvasElement.prototype, 'toBlob', { configurable: true, value: originalToBlob });
});

afterEach(() => {
  vi.restoreAllMocks();
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { configurable: true, value: originalGetContext });
});

describe('exportLocally', () => {
  it('exports PNG through the drawing worker and rasterize at scale 2 by default', async () => {
    const { exportLocally } = await import('./index');

    const out = await exportLocally({
      file: 'plano.oak',
      text: 'flow',
      format: 'png',
      options: { theme: 'dark', background: 'solid' },
    });

    expect(out.blob.type).toBe('image/png');
    expect(sheetMock).toHaveBeenCalledWith(
      { file: 'plano.oak', text: 'flow', format: 'png', options: { theme: 'dark', background: 'solid' } },
      undefined,
    );
    expect(rasterMock).toHaveBeenCalledWith('<html>sheet</html>', {
      type: 'png',
      scale: 2,
      transparent: false,
      tooLarge: expect.any(String),
    });
  });

  it('passes scale, transparency, page, signal and webp type', async () => {
    const { exportLocally } = await import('./index');
    rasterMock.mockResolvedValue({ blob: new Blob(['webp'], { type: 'image/webp' }), scale: 1 });
    const controller = new AbortController();

    const out = await exportLocally({
      file: 'plano.oak',
      text: 'flow',
      page: 'uno',
      format: 'webp',
      options: { scale: 3, background: 'transparent', theme: 'print' },
      signal: controller.signal,
      onProgress: vi.fn(),
    });

    expect(out.scale).toBe(1);
    expect(sheetMock).toHaveBeenCalledWith(
      { file: 'plano.oak', text: 'flow', page: 'uno', format: 'webp', options: { scale: 3, background: 'transparent', theme: 'print' } },
      controller.signal,
    );
    expect(rasterMock).toHaveBeenCalledWith('<html>sheet</html>', {
      type: 'webp',
      scale: 3,
      transparent: true,
      tooLarge: expect.any(String),
    });
  });

  it('exports PDF from the sheet at scale 3 with a white background', async () => {
    const { exportLocally } = await import('./index');

    const out = await exportLocally({ file: 'plano.oak', text: 'flow', format: 'pdf', options: { theme: 'light', background: 'solid' } });

    expect(out).toEqual({ blob: expect.any(Blob) });
    expect(out.blob.type).toBe('application/pdf');
    expect(sheetMock).toHaveBeenCalledWith(
      { file: 'plano.oak', text: 'flow', format: 'pdf', options: { theme: 'light', background: 'solid' } },
      undefined,
    );
    expect(fontsMock).toHaveBeenCalledTimes(1);
    expect(sheetImageMock).toHaveBeenCalledWith('<html>sheet</html>', 'FONT_CSS');
    expect(contexts).toHaveLength(1);
    expect(contexts[0]?.width).toBe(300);
    expect(contexts[0]?.height).toBe(150);
    expect(contexts[0]?.ctx.fillStyle).toBe('#ffffff');
    expect(contexts[0]?.ctx.fillRect).toHaveBeenCalledWith(0, 0, 300, 150);
    expect(pdfMock).toHaveBeenCalledWith(expect.objectContaining({ width: 300, height: 150 }), 300, 150);
    expect(contexts[0]?.ctx.fillRect).toHaveBeenCalled();
  });

  it('lowers the PDF scale when the canvas cannot make scale 3 and reports it', async () => {
    const { exportLocally } = await import('./index');
    failSizeAt = 1;

    const out = await exportLocally({ file: 'plano.oak', text: 'flow', format: 'pdf', options: {} });

    expect(out.scale).toBe(2);
    expect(contexts.map((entry) => [entry.width, entry.height])).toEqual([
      [300, 150],
      [200, 100],
    ]);
    expect(pdfMock).toHaveBeenCalledWith(expect.objectContaining({ width: 200, height: 100 }), 200, 100);
  });

  it('rejects PDF with the too-large message when scale 1 cannot be made', async () => {
    const { exportLocally } = await import('./index');
    failSizeAt = 1;
    sheetImageMock.mockResolvedValue({ image: document.createElement('img'), width: 100, height: 50 });
    let calls = 0;
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      configurable: true,
      value(this: HTMLCanvasElement, type: string) {
        if (type !== '2d') return null;
        const width = this.width;
        const height = this.height;
        calls += 1;
        return {
          fillStyle: '',
          fillRect: vi.fn(),
          drawImage: vi.fn(),
          getImageData: vi.fn(() => {
            if (calls <= 3) throw new Error('Maximum canvas size exceeded');
            return { data: new Uint8ClampedArray(width * height * 4), width, height, colorSpace: 'srgb' };
          }),
        };
      },
    });

    const { panelTexts } = await import('oak-format/engine/i18n/panel.js');
    await expect(exportLocally({ file: 'plano.oak', text: 'flow', format: 'pdf', options: {} })).rejects.toThrow(panelTexts().export.imageTooLarge);
  });

  it('rejects old-route formats instead of calling the server', async () => {
    const { exportLocally } = await import('./index');

    await expect(exportLocally({ file: 'plano.oak', text: 'flow', format: 'gif', options: {} })).rejects.toThrow();
    expect(sheetMock).not.toHaveBeenCalled();
  });

  it('calls onProgress once the export is done', async () => {
    const { exportLocally } = await import('./index');
    const onProgress = vi.fn();

    await exportLocally({ file: 'plano.oak', text: 'flow', format: 'png', options: {}, onProgress });

    expect(onProgress).toHaveBeenCalledWith(1);
  });
});
