// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const FONT_FILES = ['lato-400-latin-ext.woff2', 'lato-400.woff2', 'lato-700-latin-ext.woff2', 'lato-700.woff2', 'lato-900-latin-ext.woff2', 'lato-900.woff2'];

let fontFaceCss: typeof import('./fonts').fontFaceCss;

beforeEach(async () => {
  vi.resetModules();
  fontFaceCss = (await import('./fonts')).fontFaceCss;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function fontResponse(bytes: Uint8Array<ArrayBuffer>): Response {
  return new Response(bytes, { headers: { 'content-type': 'font/woff2' } });
}

describe('fontFaceCss', () => {
  it('fetches every Lato face and embeds them as base64', async () => {
    const fetchMock = vi.fn(async () => fontResponse(new Uint8Array([1, 2, 3])));
    vi.stubGlobal('fetch', fetchMock);

    const css = await fontFaceCss();

    expect(fetchMock).toHaveBeenCalledTimes(FONT_FILES.length);
    for (const file of FONT_FILES) expect(fetchMock).toHaveBeenCalledWith(`/fonts/${file}`);
    expect(css).toContain("font-family:'Lato'");
    expect(css).toContain('data:font/woff2;base64,AQID');
    expect(css).toContain('font-weight:400');
    expect(css).toContain('font-weight:700');
    expect(css).toContain('font-weight:900');
    expect(css.match(/@font-face/g)).toHaveLength(FONT_FILES.length);
  });

  it('requests the fonts once for several exports', async () => {
    const fetchMock = vi.fn(async () => fontResponse(new Uint8Array([1])));
    vi.stubGlobal('fetch', fetchMock);

    await fontFaceCss();
    await fontFaceCss();

    expect(fetchMock).toHaveBeenCalledTimes(FONT_FILES.length);
  });

  it('downloads once when two calls are in flight', async () => {
    const fetchMock = vi.fn(async () => fontResponse(new Uint8Array([1, 2, 3])));
    vi.stubGlobal('fetch', fetchMock);

    const [first, second] = await Promise.all([fontFaceCss(), fontFaceCss()]);

    expect(fetchMock).toHaveBeenCalledTimes(FONT_FILES.length);
    expect(first).toBe(second);
  });

  it('forgets a failed in-flight download so the next call retries', async () => {
    let offline = true;
    const fetchMock = vi.fn(async () => {
      if (offline) throw new Error('offline');
      return fontResponse(new Uint8Array([1, 2, 3]));
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(Promise.all([fontFaceCss(), fontFaceCss()])).rejects.toThrow('offline');
    offline = false;
    await expect(fontFaceCss()).resolves.toContain('data:font/woff2;base64,AQID');
    expect(fetchMock).toHaveBeenCalledTimes(FONT_FILES.length * 2);
  });

  it('does not remember a failed fetch', async () => {
    let calls = 0;
    const fetchMock = vi.fn(async () => {
      calls += 1;
      if (calls <= FONT_FILES.length) throw new Error('offline');
      return fontResponse(new Uint8Array([1, 2, 3]));
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(fontFaceCss()).rejects.toThrow('offline');
    await expect(fontFaceCss()).resolves.toContain('data:font/woff2;base64,AQID');
  });

  it('uses the interface language when a font file cannot be loaded', async () => {
    const fetchMock = vi.fn(async (url: string) => (url.endsWith('lato-400.woff2') ? new Response('missing', { status: 404 }) : fontResponse(new Uint8Array([1]))));
    vi.stubGlobal('fetch', fetchMock);

    await expect(fontFaceCss()).rejects.toThrow('No se pudo cargar la fuente lato-400.woff2.');
    document.documentElement.lang = 'en';
    try {
      await expect(fontFaceCss()).rejects.toThrow('Could not load the font lato-400.woff2.');
    } finally {
      document.documentElement.lang = '';
    }
  });
});
