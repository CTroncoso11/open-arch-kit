const PIXELS_PER_CHUNK = 65536;
const POINTS_PER_PIXEL = 0.75;

/** One RGB chunk of the image, with transparent pixels composed on white. */
function rgbChunk(data: Uint8ClampedArray<ArrayBuffer>, start: number, end: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array((end - start) * 3);
  for (let pixel = start, offset = 0; pixel < end; pixel++, offset += 3) {
    const at = pixel * 4;
    const r = data[at] ?? 0;
    const g = data[at + 1] ?? 0;
    const b = data[at + 2] ?? 0;
    const a = data[at + 3] ?? 255;
    if (a === 255) {
      out[offset] = r;
      out[offset + 1] = g;
      out[offset + 2] = b;
    } else if (a === 0) {
      out[offset] = 255;
      out[offset + 1] = 255;
      out[offset + 2] = 255;
    } else {
      const white = 255 * (255 - a);
      out[offset] = Math.round((r * a + white) / 255);
      out[offset + 1] = Math.round((g * a + white) / 255);
      out[offset + 2] = Math.round((b * a + white) / 255);
    }
  }
  return out;
}

async function deflate(data: Uint8ClampedArray<ArrayBuffer>, count: number): Promise<Uint8Array<ArrayBuffer>[]> {
  const compression = new CompressionStream('deflate');
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  const collecting = (async () => {
    const reader = compression.readable.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
    }
  })();
  const writer = compression.writable.getWriter();
  for (let start = 0; start < count; start += PIXELS_PER_CHUNK) {
    await writer.write(rgbChunk(data, start, Math.min(start + PIXELS_PER_CHUNK, count)));
  }
  await writer.close();
  await collecting;
  return chunks;
}

/** A one-page PDF 1.4 that draws the image on page-sized white at 96 dpi. */
export async function imagePdf(pixels: ImageData, widthPx: number, heightPx: number): Promise<Blob> {
  const chunks = await deflate(pixels.data, pixels.width * pixels.height);
  const imageLength = chunks.reduce((total, chunk) => total + chunk.length, 0);
  const widthPt = widthPx * POINTS_PER_PIXEL;
  const heightPt = heightPx * POINTS_PER_PIXEL;
  const content = `q\n${widthPt} 0 0 ${heightPt} 0 0 cm\n/Im0 Do\nQ\n`;
  const parts: BlobPart[] = [];
  const offsets: number[] = [];
  let length = 0;
  const text = (value: string): void => {
    parts.push(value);
    length += value.length;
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
  text(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${pixels.width} /Height ${pixels.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${imageLength} >>\nstream\n`);
  for (const chunk of chunks) {
    parts.push(chunk);
    length += chunk.length;
  }
  text('\nendstream\nendobj\n');
  object(5, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);

  const xrefOffset = length;
  const xref: string[] = [`xref\n0 ${offsets.length}\n`, '0000000000 65535 f \n'];
  for (let id = 1; id < offsets.length; id++) {
    xref.push(`${String(offsets[id] ?? 0).padStart(10, '0')} 00000 n \n`);
  }
  xref.push(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);
  text(xref.join(''));
  return new Blob(parts, { type: 'application/pdf' });
}
