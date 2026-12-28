import { describe, expect, it } from 'vitest';
import { imagePdf } from './pdf';

const decoder = new TextDecoder('latin1');

/** Minimal typed ImageData stand-in: Node has no ImageData constructor. */
function pixels(data: readonly number[], width: number, height: number): ImageData {
  return { data: new Uint8ClampedArray(data), width, height, colorSpace: 'srgb' };
}

async function bytesOf(blob: Blob): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await blob.arrayBuffer());
}

interface ParsedPdf {
  text: string;
  bytes: Uint8Array<ArrayBuffer>;
  offsets: number[];
  xrefOffset: number;
}

function parseXref(bytes: Uint8Array<ArrayBuffer>, text: string): ParsedPdf {
  const start = /startxref\n(\d+)\n%%EOF\n$/.exec(text);
  if (!start?.[1]) throw new Error('missing startxref');
  const xrefOffset = Number(start[1]);
  expect(decoder.decode(bytes.subarray(xrefOffset, xrefOffset + 4))).toBe('xref');
  const lines = decoder.decode(bytes.subarray(xrefOffset)).split('\n');
  expect(lines[1]).toBe('0 6');
  expect(lines[2]).toBe('0000000000 65535 f ');
  const offsets = [0];
  for (let n = 1; n <= 5; n++) {
    const line = lines[2 + n] ?? '';
    expect(line.slice(10)).toBe(' 00000 n ');
    const offset = Number(line.slice(0, 10));
    expect(line.slice(0, 10)).toBe(String(offset).padStart(10, '0'));
    expect(decoder.decode(bytes.subarray(offset, offset + 7))).toBe(`${n} 0 obj`);
    offsets.push(offset);
  }
  return { text, bytes, offsets, xrefOffset };
}

async function inflate(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const body = new Response(bytes).body;
  if (!body) throw new Error('missing body');
  const stream = body.pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function imageStream(parsed: ParsedPdf): { header: string; compressed: Uint8Array<ArrayBuffer> } {
  const imageOffset = parsed.offsets[4];
  if (imageOffset === undefined) throw new Error('missing image object');
  const object = decoder.decode(parsed.bytes.subarray(imageOffset));
  const streamAt = object.indexOf('stream\n');
  if (streamAt < 0) throw new Error('missing image stream');
  const header = object.slice(0, streamAt);
  const length = Number(/\/Length (\d+)/.exec(header)?.[1]);
  const start = imageOffset + streamAt + 'stream\n'.length;
  return { header, compressed: parsed.bytes.subarray(start, start + length) };
}

describe('imagePdf', () => {
  it('writes a PDF 1.4 with one page sized in points', async () => {
    const blob = await imagePdf(pixels([255, 0, 0, 255], 1, 1), 101, 63);
    expect(blob.type).toBe('application/pdf');
    const text = decoder.decode(await bytesOf(blob));
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('/Type /Catalog');
    expect(text).toContain('/Type /Pages');
    expect(text).toContain('/Kids [3 0 R]');
    expect(text).toContain('/Count 1');
    expect(text.match(/\/Type \/Page\b/g)).toHaveLength(1);
    expect(text).toContain('/MediaBox [0 0 75.75 47.25]');
    expect(text).toMatch(/\/Type \/Page\b.*\/Contents 5 0 R/);
    expect(text).toContain('/Type /XObject');
    expect(text).toContain('/Subtype /Image');
    expect(text).toContain('/Width 1');
    expect(text).toContain('/Height 1');
    expect(text).toContain('/ColorSpace /DeviceRGB');
    expect(text).toContain('/BitsPerComponent 8');
    expect(text).toContain('/Filter /FlateDecode');
    expect(text).toContain('/Im0 Do');
    expect(text).toContain('<< /Size 6 /Root 1 0 R >>');
  });

  it('points every xref entry, the trailer and startxref to the right bytes', async () => {
    const blob = await imagePdf(pixels([1, 2, 3, 255], 1, 1), 10, 10);
    const bytes = await bytesOf(blob);
    const text = decoder.decode(bytes);
    const parsed = parseXref(bytes, text);
    const lines = decoder.decode(bytes.subarray(parsed.xrefOffset)).split('\n');
    const trailer = lines.indexOf('trailer');
    expect(trailer).toBeGreaterThan(0);
    expect(lines[trailer + 1]).toBe('<< /Size 6 /Root 1 0 R >>');
    expect(lines[trailer + 3]).toBe(String(parsed.xrefOffset));
  });

  it('stores the image as FlateDecode and composes transparent pixels on white', async () => {
    const blob = await imagePdf(
      pixels([10, 20, 30, 255, 0, 0, 0, 0, 100, 150, 200, 128, 255, 0, 128, 255], 2, 2),
      2,
      2,
    );
    const bytes = await bytesOf(blob);
    const parsed = parseXref(bytes, decoder.decode(bytes));
    const { header, compressed } = imageStream(parsed);
    expect(header).toContain('/Filter /FlateDecode');
    const rgb = await inflate(compressed);
    expect(Array.from(rgb)).toEqual([10, 20, 30, 255, 255, 255, 177, 202, 227, 255, 0, 128]);
  });

  it('uses the image size for the image stream and dictionary and the page size for the page', async () => {
    const width = 6;
    const height = 3;
    const rgba = new Uint8ClampedArray(width * height * 4);
    const expected = new Uint8Array(width * height * 3);
    for (let i = 0; i < width * height; i++) {
      const r = (i * 11) % 256;
      const g = (i * 17) % 256;
      const b = (i * 23) % 256;
      rgba[i * 4] = r;
      rgba[i * 4 + 1] = g;
      rgba[i * 4 + 2] = b;
      rgba[i * 4 + 3] = 255;
      expected[i * 3] = r;
      expected[i * 3 + 1] = g;
      expected[i * 3 + 2] = b;
    }
    const blob = await imagePdf({ data: rgba, width, height, colorSpace: 'srgb' }, 2, 1);
    const bytes = await bytesOf(blob);
    const parsed = parseXref(bytes, decoder.decode(bytes));
    const image = imageStream(parsed);

    expect(image.header).toContain('/Width 6');
    expect(image.header).toContain('/Height 3');
    expect(parsed.text).toContain('/MediaBox [0 0 1.5 0.75]');
    const rgb = await inflate(image.compressed);
    expect(rgb).toHaveLength(width * height * 3);
    expect(rgb).toEqual(expected);
  });

  it('puts a newline before the content endstream that is not part of its Length', async () => {
    const blob = await imagePdf(pixels([1, 2, 3, 255], 1, 1), 10, 10);
    const bytes = await bytesOf(blob);
    const parsed = parseXref(bytes, decoder.decode(bytes));
    const contentOffset = parsed.offsets[5];
    if (contentOffset === undefined) throw new Error('missing content object');
    const object = decoder.decode(bytes.subarray(contentOffset));
    const streamAt = object.indexOf('stream\n');
    if (streamAt < 0) throw new Error('missing content stream');
    const header = object.slice(0, streamAt);
    const length = Number(/\/Length (\d+)/.exec(header)?.[1]);
    const start = contentOffset + streamAt + 'stream\n'.length;
    const after = decoder.decode(bytes.subarray(start + length, start + length + 10));

    expect(after).toBe('\nendstream');
  });

  it('encodes large images in chunks without losing pixels', async () => {
    const width = 260;
    const height = 260;
    const rgba = new Uint8ClampedArray(width * height * 4);
    const expected = new Uint8Array(width * height * 3);
    for (let i = 0; i < width * height; i++) {
      const r = i % 256;
      const g = (i * 3) % 256;
      const b = (i * 7) % 256;
      rgba[i * 4] = r;
      rgba[i * 4 + 1] = g;
      rgba[i * 4 + 2] = b;
      rgba[i * 4 + 3] = 255;
      expected[i * 3] = r;
      expected[i * 3 + 1] = g;
      expected[i * 3 + 2] = b;
    }
    const blob = await imagePdf({ data: rgba, width, height, colorSpace: 'srgb' }, width, height);
    const bytes = await bytesOf(blob);
    const image = imageStream(parseXref(bytes, decoder.decode(bytes)));
    expect(Array.from(image.compressed.subarray(0, 2))).toEqual([0x78, 0x9c]);
    expect(await inflate(image.compressed)).toEqual(expected);
  });
});
