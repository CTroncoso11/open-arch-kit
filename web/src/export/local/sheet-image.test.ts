// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanSheetHtml, sheetImage, svgDataUrl } from './sheet-image';

const SHEET_HTML =
  '<!doctype html><html><head><link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Lato&display=swap" rel="stylesheet"><style>.x{color:red}</style></head><body class="oak-diagram"><div class="oak-sheet">sheet</div></body></html>';

const STYLED_SHEET =
  '<!doctype html><html><head><style>svg .er-tone-base{color:var(--blue)} svg .n, .x{fill:red} .oak-theme-print svg{filter:grayscale(1)} @media (min-width:1px){svg .a, svg .b{fill:blue}}</style></head><body class="oak-diagram"><div class="oak-sheet">sheet</div></body></html>';

class FakeImage {
  src = '';
  decode(): Promise<void> {
    return Promise.resolve();
  }
}

/** Makes the sheet iframe lay out in this realm, so its getBoundingClientRect can be mocked. */
function installFakeIframe(): void {
  const frame = document.createElement('iframe');
  Object.defineProperty(frame, 'contentDocument', { value: document.implementation.createHTMLDocument(''), configurable: true });
  const real = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation((tag: string, options?: ElementCreationOptions) => (tag === 'iframe' ? frame : real(tag, options)));
}

beforeEach(() => {
  document.body.innerHTML = '';
  vi.stubGlobal('Image', FakeImage);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('cleanSheetHtml', () => {
  it('removes the Google Fonts links and injects the css at the start of the head', () => {
    const out = cleanSheetHtml(SHEET_HTML, '.f{font-family:Lato}');
    expect(out).not.toContain('fonts.googleapis.com');
    expect(out).toContain('<style>.f{font-family:Lato}</style>');
    expect(out).toContain('<style>.x{color:red}</style>');
  });

  it('removes a preconnect to fonts.gstatic.com', () => {
    const html = '<html><head><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin></head><body></body></html>';
    expect(cleanSheetHtml(html)).not.toContain('fonts.gstatic.com');
  });

  it('leaves the document unchanged when no css is given', () => {
    expect(cleanSheetHtml(SHEET_HTML)).not.toContain('fonts.googleapis.com');
    expect(cleanSheetHtml(SHEET_HTML)).toContain('<style>.x{color:red}</style>');
  });
});

describe('svgDataUrl', () => {
  it('wraps the document in an svg foreignObject and encodes it, keeping the body class', () => {
    const doc = '<html xmlns="http://www.w3.org/1999/xhtml"><body class="oak-diagram"><div class="oak-sheet"></div></body></html>';
    const url = svgDataUrl(doc, 200, 100);
    const svg = decodeURIComponent(url.slice(url.indexOf(',') + 1));
    expect(url.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100">');
    expect(svg).toContain('<foreignObject width="200" height="100">');
    expect(svg).toContain('class="oak-diagram"');
  });
});

describe('sheetImage', () => {
  it('rounds the measured size up and returns an SVG image with the fonts embedded', async () => {
    installFakeIframe();
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ width: 100.4, height: 50.6 } as DOMRect);

    const result = await sheetImage(SHEET_HTML, '.f{font-family:Lato}');

    expect(result.width).toBe(101);
    expect(result.height).toBe(51);
    expect(result.image.src.startsWith('data:image/svg+xml')).toBe(true);
    const svg = decodeURIComponent(result.image.src.slice(result.image.src.indexOf(',') + 1));
    expect(svg).toContain('class="oak-diagram"');
    expect(svg).toContain('.f{font-family:Lato}');
    expect(svg).not.toContain('fonts.googleapis.com');
    expect(document.body.querySelector('iframe')).toBeNull();
  });

  it('scopes selectors starting with svg under :where(body) in the image styles', async () => {
    installFakeIframe();
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ width: 100, height: 50 } as DOMRect);

    const result = await sheetImage(STYLED_SHEET);

    const svg = decodeURIComponent(result.image.src.slice(result.image.src.indexOf(',') + 1));
    expect(svg).toContain(':where(body) svg .er-tone-base');
    expect(svg).toContain(':where(body) svg .n, .x');
    expect(svg).toContain('.oak-theme-print svg');
    const media = /@media\s*\(min-width:\s*1px\)\s*\{([\s\S]*?)\}/.exec(svg)?.[1] ?? '';
    expect(media).toContain(':where(body) svg .a, :where(body) svg .b');
  });

  it('reports a missing sheet in Spanish', async () => {
    installFakeIframe();

    await expect(sheetImage('<html><head></head><body></body></html>')).rejects.toThrow('La hoja no tiene .oak-sheet.');
    expect(document.body.querySelector('iframe')).toBeNull();
  });

  it('reports a missing sheet in English', async () => {
    installFakeIframe();
    document.documentElement.lang = 'en';
    try {
      await expect(sheetImage('<html><head></head><body></body></html>')).rejects.toThrow('The sheet has no .oak-sheet.');
    } finally {
      document.documentElement.lang = '';
    }
  });
});
