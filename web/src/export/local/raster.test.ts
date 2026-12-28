// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rasterize } from './raster';
import { sheetImage } from './sheet-image';
import { fontFaceCss } from './fonts';

vi.mock('./sheet-image', () => ({ sheetImage: vi.fn() }));
vi.mock('./fonts', () => ({ fontFaceCss: vi.fn(async () => 'CSS') }));

interface Ctx {
  fillStyle: string;
  fillRect: ReturnType<typeof vi.fn>;
  drawImage: ReturnType<typeof vi.fn>;
}

const contexts: Ctx[] = [];
const canvases: Array<{ canvas: HTMLCanvasElement; width: number; height: number }> = [];
const blobCalls: Array<{ type?: string; quality?: number }> = [];
let blobBehavior: (cb: (blob: Blob | null) => void) => void = (cb) => cb(null);

const originalGetContext = HTMLCanvasElement.prototype.getContext;
const originalToBlob = HTMLCanvasElement.prototype.toBlob;

beforeEach(() => {
  contexts.length = 0;
  canvases.length = 0;
  blobCalls.length = 0;
  blobBehavior = (cb) => cb(null);
  vi.mocked(sheetImage).mockReset();
  vi.mocked(sheetImage).mockResolvedValue({ image: document.createElement('img'), width: 100, height: 50 });
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value(this: HTMLCanvasElement, type: string) {
      canvases.push({ canvas: this, width: this.width, height: this.height });
      if (type !== '2d') return null;
      const ctx: Ctx = { fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn() };
      contexts.push(ctx);
      return ctx;
    },
  });
  Object.defineProperty(HTMLCanvasElement.prototype, 'toBlob', {
    configurable: true,
    value(this: HTMLCanvasElement, cb: (blob: Blob | null) => void, type?: string, quality?: number) {
      blobCalls.push({ type, quality });
      blobBehavior(cb);
    },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { configurable: true, value: originalGetContext });
  Object.defineProperty(HTMLCanvasElement.prototype, 'toBlob', { configurable: true, value: originalToBlob });
});

describe('rasterize', () => {
  it('paints white first unless transparent', async () => {
    blobBehavior = (cb) => cb(new Blob(['x'], { type: 'image/png' }));

    await rasterize('<html></html>', { type: 'png', scale: 1, transparent: false, tooLarge: 'too large' });
    expect(contexts[0]?.fillStyle).toBe('#ffffff');
    expect(contexts[0]?.fillRect).toHaveBeenCalledWith(0, 0, 100, 50);
    expect(contexts[0]?.drawImage).toHaveBeenCalled();

    contexts.length = 0;
    canvases.length = 0;
    await rasterize('<html></html>', { type: 'png', scale: 1, transparent: true, tooLarge: 'too large' });
    expect(contexts[0]?.fillRect).not.toHaveBeenCalled();
  });

  it('tries the next lower scale when toBlob gives nothing', async () => {
    let attempt = 0;
    blobBehavior = (cb) => {
      attempt += 1;
      if (attempt === 1) cb(null);
      else cb(new Blob(['x'], { type: 'image/png' }));
    };

    const out = await rasterize('<html></html>', { type: 'png', scale: 3, transparent: false, tooLarge: 'too large' });

    expect(out.scale).toBe(2);
    expect(canvases[1]?.width).toBe(200);
  });

  it('tries the next lower scale when toBlob throws a size error', async () => {
    let attempt = 0;
    blobBehavior = (cb) => {
      attempt += 1;
      if (attempt === 1) throw new Error('Maximum canvas size exceeded');
      cb(new Blob(['x'], { type: 'image/png' }));
    };

    const out = await rasterize('<html></html>', { type: 'png', scale: 2, transparent: false, tooLarge: 'too large' });

    expect(out.scale).toBe(1);
  });

  it('rejects with the clear message when scale 1 gives nothing', async () => {
    blobBehavior = (cb) => cb(null);

    await expect(rasterize('<html></html>', { type: 'png', scale: 1, transparent: false, tooLarge: 'no se puede' })).rejects.toThrow('no se puede');
  });

  it('frees the canvas after painting', async () => {
    blobBehavior = (cb) => cb(new Blob(['x'], { type: 'image/png' }));

    await rasterize('<html></html>', { type: 'png', scale: 2, transparent: false, tooLarge: 'too large' });

    expect(canvases[0]?.canvas.width).toBe(0);
    expect(canvases[0]?.canvas.height).toBe(0);
  });

  it('writes webp with quality 1', async () => {
    blobBehavior = (cb) => cb(new Blob(['x'], { type: 'image/webp' }));

    await rasterize('<html></html>', { type: 'webp', scale: 1, transparent: false, tooLarge: 'too large' });

    expect(blobCalls[0]).toEqual({ type: 'image/webp', quality: 1 });
  });

  it.each([
    ['webp', 'image/png'],
    ['png', 'image/webp'],
  ] as const)('rejects %s when the canvas writes %s instead', async (type, actual) => {
    blobBehavior = (cb) => cb(new Blob(['x'], { type: actual }));

    await expect(rasterize('<html></html>', { type, scale: 2, transparent: false, tooLarge: 'too large' })).rejects.toThrow(
      'Este navegador no puede crear este formato.',
    );
    expect(canvases).toHaveLength(1);
  });

  it('passes the embedded fonts to sheetImage', async () => {
    blobBehavior = (cb) => cb(new Blob(['x'], { type: 'image/png' }));

    await rasterize('<html></html>', { type: 'png', scale: 1, transparent: false, tooLarge: 'too large' });

    expect(sheetImage).toHaveBeenCalledWith('<html></html>', 'CSS');
    expect(fontFaceCss).toHaveBeenCalledTimes(1);
  });
});
