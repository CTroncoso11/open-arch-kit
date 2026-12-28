import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateSync } from 'node:zlib';
import type { CompareReply, PdfReply, WebpReply } from './check-export-page.js';
import {
  comboPlan,
  evaluateCompare,
  evaluatePdf,
  evaluateWebp,
  EXTRA_EXAMPLES,
  THEMES,
  type Background,
  type ExportScale,
  type Theme,
} from './check-export-checks.js';
import { composeOnWhite, seenDifference, webpDifference } from './check-export-pixels.js';

function solidReply(width: number, height: number, overrides: Partial<CompareReply> = {}): CompareReply {
  const stats = { width, height, content: 100, transparentPixels: 0, semiTransparentPixels: 0, cornerAlpha: 255 };
  return {
    mime: 'image/png',
    usedScale: 3,
    msRaster: 1,
    msCompare: 1,
    local: stats,
    server: { ...stats, width, height },
    diffPixels: 0,
    comparedPixels: 100,
    ...overrides,
  };
}

function webpReply(overrides: Partial<WebpReply> = {}): WebpReply {
  return {
    supported: true,
    mime: 'image/webp',
    pngWidth: 2,
    pngHeight: 1,
    webpWidth: 2,
    webpHeight: 1,
    differingPixels: 0,
    totalPixels: 2,
    differentAlphaPixels: 0,
    differentOpaquePixels: 0,
    maxChannelDelta: 0,
    maxAlphaDelta: 0,
    ms: 1,
    ...overrides,
  };
}

function pdfBytes(width: number, height: number, rgb: Buffer, widthPt = width * 0.75, heightPt = height * 0.75): Buffer {
  const compressed = deflateSync(rgb);
  const content = `q\n${widthPt} 0 0 ${heightPt} 0 0 cm\n/Im0 Do\nQ\n`;
  const parts: Buffer[] = [];
  const offsets: number[] = [];
  let length = 0;
  const text = (value: string): void => {
    const bytes = Buffer.from(value, 'latin1');
    parts.push(bytes);
    length += bytes.length;
  };
  const object = (id: number, body: string): void => {
    offsets[id] = length;
    text(`${id} 0 obj\n${body}\nendobj\n`);
  };
  text('%PDF-1.4\n');
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  object(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${widthPt} ${heightPt}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
  offsets[4] = length;
  text(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${compressed.length} >>\nstream\n`);
  parts.push(compressed);
  length += compressed.length;
  text('\nendstream\nendobj\n');
  object(5, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  const xrefOffset = length;
  const xref = [`xref\n0 ${offsets.length}\n`, '0000000000 65535 f \n'];
  for (let id = 1; id < offsets.length; id++) xref.push(`${String(offsets[id] ?? 0).padStart(10, '0')} 00000 n \n`);
  xref.push(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);
  text(xref.join(''));
  return Buffer.concat(parts);
}

function serverImage(width: number, height: number, rgb: readonly number[]): { width: number; height: number; data: Uint8Array } {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = rgb[i * 3] ?? 0;
    data[i * 4 + 1] = rgb[i * 3 + 1] ?? 0;
    data[i * 4 + 2] = rgb[i * 3 + 2] ?? 0;
    data[i * 4 + 3] = 255;
  }
  return { width, height, data };
}

function pdfReply(overrides: Partial<PdfReply> = {}): PdfReply {
  return { base64: '', mime: 'application/pdf', usedScale: 3, ms: 1, ...overrides };
}

test('comboPlan covers every theme, background and scale on the smaller set', () => {
  const names = [...EXTRA_EXAMPLES, 'arch.json'];
  const plan = comboPlan(names);
  assert.equal(new Set(plan.map((combo) => combo.key)).size, plan.length);
  const extra = new Set(EXTRA_EXAMPLES);
  for (const name of names) {
    const rows = plan.filter((combo) => combo.example === name);
    if (extra.has(name)) {
      for (const theme of THEMES) {
        for (const background of ['solid', 'transparent'] as const satisfies readonly Background[]) {
          for (const scale of [1, 2, 3] as const satisfies readonly ExportScale[]) {
            assert.ok(rows.some((row) => row.theme === theme && row.background === background && row.scale === scale), `${name} ${theme} ${background} ${scale}`);
          }
        }
      }
      assert.equal(rows.length, 18);
    } else {
      assert.ok(rows.some((row) => row.theme === 'light' && row.background === 'solid' && row.scale === 1));
      assert.ok(rows.some((row) => row.theme === 'dark' && row.background === 'solid' && row.scale === 3));
      assert.ok(rows.some((row) => row.theme === 'light' && row.background === 'transparent' && row.scale === 1));
      assert.ok(rows.some((row) => row.theme === 'print' && row.background === 'solid' && row.scale === 2));
      assert.equal(rows.length, 6);
    }
  }
});

test('compare accepts one CSS px at the export scale and rejects more', () => {
  const combo: { key: string; example: string; theme: Theme; background: Background; scale: ExportScale } = {
    key: 'flow.json|light|3|solid',
    example: 'flow.json',
    theme: 'light',
    background: 'solid',
    scale: 3,
  };
  const threePx = solidReply(100, 100, {
    local: { width: 103, height: 100, content: 100, transparentPixels: 0, semiTransparentPixels: 0, cornerAlpha: 255 },
  });
  assert.deepEqual(evaluateCompare('chromium', combo, threePx).failures, []);
  const fourPx = solidReply(100, 100, {
    local: { width: 104, height: 100, content: 100, transparentPixels: 0, semiTransparentPixels: 0, cornerAlpha: 255 },
  });
  assert.ok(evaluateCompare('chromium', combo, fourPx).failures.some((failure) => failure.startsWith('size: width')));

  const onePx = evaluateCompare('chromium', { ...combo, scale: 1 }, solidReply(100, 100, {
    usedScale: 1,
    local: { width: 102, height: 100, content: 100, transparentPixels: 0, semiTransparentPixels: 0, cornerAlpha: 255 },
  }));
  assert.ok(onePx.failures.some((failure) => failure.startsWith('size: width')));
});

test('webp unsupported fails when supportedFormats advertises webp', () => {
  const row = { key: 'flow.json|light|1|solid', example: 'flow.json', background: 'solid' as const };
  const unsupported = webpReply({ supported: false, mime: 'image/png' });
  const claimsSupported = evaluateWebp({ name: 'chromium', formats: ['png', 'webp'] }, row, unsupported);
  assert.ok(claimsSupported.failures.some((failure) => failure.includes('supportedFormats() includes webp')));
  const trulyUnsupported = evaluateWebp({ name: 'chromium', formats: ['png'] }, row, unsupported);
  assert.deepEqual(trulyUnsupported.failures, []);
});

test('webp compares colours after composing half-transparent pixels on white', () => {
  const blackTinyAlpha = 0 | (0 << 8) | (0 << 16) | (1 << 24);
  const redTinyAlpha = 100 | (0 << 8) | (0 << 16) | (1 << 24);
  assert.equal(composeOnWhite(blackTinyAlpha), composeOnWhite(redTinyAlpha));
  const halfAlphaWhite = 0 | (0 << 8) | (0 << 16) | (128 << 24);
  assert.equal(composeOnWhite(halfAlphaWhite), 0x7f7f7f);
  const halfAlphaBlack = 0 | (0 << 8) | (0 << 16) | (128 << 24);
  const halfAlphaGrey = 1 | (0 << 8) | (0 << 16) | (128 << 24);
  assert.equal(webpDifference(halfAlphaBlack, halfAlphaGrey), 0);
  const opaqueBlack = 0 | (0 << 8) | (0 << 16) | (255 << 24);
  const opaqueGrey = 1 | (0 << 8) | (0 << 16) | (255 << 24);
  assert.equal(webpDifference(opaqueBlack, opaqueGrey), 1);
});

test('png compares what is seen: an almost clear pixel has no colour, and an opaque one keeps all of it', () => {
  const pixel = (r: number, g: number, b: number, a: number): number => r | (g << 8) | (b << 16) | (a << 24);
  assert.ok(seenDifference(pixel(255, 0, 0, 1), pixel(128, 0, 0, 2)) <= 4);
  assert.equal(seenDifference(pixel(10, 20, 30, 255), pixel(40, 60, 80, 255)), 120);
  assert.ok(seenDifference(pixel(255, 255, 255, 255), pixel(255, 255, 255, 100)) > 90);
});

test('pdf compares the decoded image with the server PNG', () => {
  const serverRgb = [10, 20, 30, 200, 100, 50];
  const server = serverImage(2, 1, serverRgb);
  const same = evaluatePdf('chromium', pdfReply(), pdfBytes(2, 1, Buffer.from(serverRgb)), 1, server);
  assert.deepEqual(same.failures, []);

  const different = evaluatePdf('chromium', pdfReply(), pdfBytes(2, 1, Buffer.from([10, 20, 30, 0, 255, 0])), 1, server);
  assert.ok(different.failures.some((failure) => failure.startsWith('pixels:')));

  const lowered = evaluatePdf('chromium', pdfReply({ usedScale: 2 }), pdfBytes(2, 1, Buffer.from(serverRgb)), 1, server);
  assert.ok(lowered.failures.some((failure) => failure.includes('scale 2')));

  const wrongSize = evaluatePdf('chromium', pdfReply(), pdfBytes(7, 1, Buffer.from([...serverRgb, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])), 1, server);
  assert.ok(wrongSize.failures.some((failure) => failure.startsWith('size: PDF image')));
});
