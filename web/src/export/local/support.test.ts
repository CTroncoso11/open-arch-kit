// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let supportedFormats: typeof import('./support').supportedFormats;

beforeEach(async () => {
  vi.resetModules();
  supportedFormats = (await import('./support')).supportedFormats;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('supportedFormats', () => {
  it('always includes PNG, SVG, PDF and GIF', async () => {
    vi.stubGlobal('VideoEncoder', undefined);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => callback(null));

    const formats = await supportedFormats();

    expect(formats.has('png')).toBe(true);
    expect(formats.has('svg')).toBe(true);
    expect(formats.has('svg-animated')).toBe(true);
    expect(formats.has('pdf')).toBe(true);
    expect(formats.has('gif')).toBe(true);
    expect(formats.has('webp')).toBe(false);
    expect(formats.has('webm')).toBe(false);
    expect(formats.has('mp4')).toBe(false);
  });

  it('adds webp and webp-animated when a canvas writes image/webp', async () => {
    vi.stubGlobal('VideoEncoder', undefined);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback, type) => callback(new Blob(['x'], { type })));

    const formats = await supportedFormats();

    expect(formats.has('webp')).toBe(true);
    expect(formats.has('webp-animated')).toBe(true);
  });

  it('leaves webp out when the blob is another type', async () => {
    vi.stubGlobal('VideoEncoder', undefined);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => callback(new Blob(['x'], { type: 'image/png' })));

    const formats = await supportedFormats();

    expect(formats.has('webp')).toBe(false);
    expect(formats.has('webp-animated')).toBe(false);
  });

  it('adds webm and mp4 from VideoEncoder.isConfigSupported', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => callback(null));
    vi.stubGlobal('VideoEncoder', {
      isConfigSupported: vi.fn(async (config: { codec: string }) => ({ supported: config.codec === 'vp8' })),
    });

    const formats = await supportedFormats();

    expect(formats.has('webm')).toBe(true);
    expect(formats.has('mp4')).toBe(false);
  });

  it('adds mp4 when VideoEncoder supports the exact H.264 codec', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => callback(null));
    const isConfigSupported = vi.fn(async (config: { codec: string }) => ({ supported: config.codec === 'avc1.424016' }));
    vi.stubGlobal('VideoEncoder', { isConfigSupported });

    const formats = await supportedFormats();

    expect(formats.has('mp4')).toBe(true);
    expect(formats.has('webm')).toBe(false);
    expect(isConfigSupported).toHaveBeenCalledWith({ codec: 'vp8', width: 640, height: 360 });
    expect(isConfigSupported).toHaveBeenCalledWith({ codec: 'avc1.424016', width: 640, height: 360 });
  });

  it('leaves mp4 out when VideoEncoder does not support the exact H.264 codec', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => callback(null));
    const isConfigSupported = vi.fn(async () => ({ supported: false }));
    vi.stubGlobal('VideoEncoder', { isConfigSupported });

    const formats = await supportedFormats();

    expect(formats.has('mp4')).toBe(false);
    expect(isConfigSupported).toHaveBeenCalledWith({ codec: 'vp8', width: 640, height: 360 });
    expect(isConfigSupported).toHaveBeenCalledWith({ codec: 'avc1.424016', width: 640, height: 360 });
  });

  it('leaves webm and mp4 out without VideoEncoder', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => callback(null));
    vi.stubGlobal('VideoEncoder', undefined);

    const formats = await supportedFormats();

    expect(formats.has('webm')).toBe(false);
    expect(formats.has('mp4')).toBe(false);
  });

  it('checks once and caches the answer', async () => {
    const toBlob = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => callback(null));
    const isConfigSupported = vi.fn(async () => ({ supported: false }));
    vi.stubGlobal('VideoEncoder', { isConfigSupported });

    await supportedFormats();
    await supportedFormats();

    expect(toBlob).toHaveBeenCalledTimes(1);
    expect(isConfigSupported).toHaveBeenCalledTimes(2);
  });

  it('probes video codecs at the requested frame size', async () => {
    vi.stubGlobal('navigator', { vendor: 'Google Inc.', userAgent: 'Mozilla/5.0 Chrome/120.0.0.0' });
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => callback(null));
    const isConfigSupported = vi.fn(async () => ({ supported: true }));
    vi.stubGlobal('VideoEncoder', { isConfigSupported });

    const formats = await supportedFormats({ width: 6364, height: 2786 });

    expect(formats.has('webm')).toBe(true);
    expect(formats.has('mp4')).toBe(true);
    expect(isConfigSupported).toHaveBeenCalledWith({ codec: 'vp8', width: 6364, height: 2786 });
    expect(isConfigSupported).toHaveBeenCalledWith({ codec: 'avc1.64003c', width: 6364, height: 2786 });
  });

  it('pads odd widths for VP8 and crops them for MP4', async () => {
    vi.stubGlobal('navigator', { vendor: 'Google Inc.', userAgent: 'Mozilla/5.0 Chrome/120.0.0.0' });
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => callback(null));
    const isConfigSupported = vi.fn(async () => ({ supported: true }));
    vi.stubGlobal('VideoEncoder', { isConfigSupported });

    await supportedFormats({ width: 1359, height: 730 });

    expect(isConfigSupported).toHaveBeenCalledWith({ codec: 'vp8', width: 1360, height: 730 });
    expect(isConfigSupported).toHaveBeenCalledWith({ codec: 'avc1.640020', width: 1358, height: 730 });
  });
});
