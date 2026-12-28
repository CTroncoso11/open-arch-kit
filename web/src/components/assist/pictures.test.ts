// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ImagePart } from '../../../../src/assist/chat.ts';
import { base64Of, fitted, isSeeThrough, pastedPictures, pictureOf, readPictures, SIDE_MAX, urlOf } from './pictures';

const PNG: ImagePart = { type: 'image', media: 'image/png', data: 'AAAA' };
const file = (name: string, type = 'image/png'): File => new File(['x'], name, { type });

interface Browser {
  width: number;
  height: number;
  /** The opacity of all its pixels. */
  alpha?: number;
  decode?: () => Promise<void>;
}

/** jsdom has no canvas and reads no image: this says what the browser would find in the file. */
function stubBrowser({ width, height, alpha = 255, decode = () => Promise.resolve() }: Browser) {
  const drawImage = vi.fn();
  const revokeObjectURL = vi.fn();
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL }));
  vi.stubGlobal(
    'Image',
    class {
      src = '';
      naturalWidth = width;
      naturalHeight = height;
      decode = decode;
    },
  );
  const context = { drawImage, getImageData: () => ({ data: Uint8ClampedArray.from([0, 0, 0, 255, 9, 9, 9, alpha]) }) };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as RenderingContext as never);
  const toBlob = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done, type = '') => done(new Blob(['abc'], { type })));
  return { drawImage, revokeObjectURL, toBlob };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the size of a picture', () => {
  it.each([
    [{ width: 4032, height: 3024 }, { width: SIDE_MAX, height: 1176 }],
    [{ width: 1000, height: 3136 }, { width: 500, height: SIDE_MAX }],
    [{ width: 800, height: 600 }, { width: 800, height: 600 }],
    [{ width: 20_000, height: 1 }, { width: SIDE_MAX, height: 1 }],
  ])('%o fits as %o', (from, to) => {
    expect(fitted(from)).toEqual(to);
  });
});

describe('pictureOf', () => {
  it('makes a photo smaller and sends it as jpeg', async () => {
    const { drawImage, toBlob, revokeObjectURL } = stubBrowser({ width: 3136, height: 1568 });
    expect(await pictureOf(file('foto.heic', 'image/heic'))).toEqual({ type: 'image', media: 'image/jpeg', data: btoa('abc') });
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, SIDE_MAX, SIDE_MAX / 2);
    expect(toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', 0.9);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:x');
  });

  it('keeps what shows through as png', async () => {
    stubBrowser({ width: 100, height: 100, alpha: 0 });
    expect((await pictureOf(file('logo.webp', 'image/webp'))).media).toBe('image/png');
  });

  it('fails for what the browser cannot read, and for an image with no size', async () => {
    const { revokeObjectURL } = stubBrowser({ width: 10, height: 10, decode: () => Promise.reject(new Error('EncodingError')) });
    await expect(pictureOf(file('foto.heic', 'image/heic'))).rejects.toThrow();
    expect(revokeObjectURL).toHaveBeenCalled();
    stubBrowser({ width: 0, height: 0 });
    await expect(pictureOf(file('vacia.svg', 'image/svg+xml'))).rejects.toThrow();
  });
});

describe('readPictures', () => {
  const read = (f: Blob): Promise<ImagePart> => ((f as File).name.endsWith('.pdf') ? Promise.reject(new Error('no')) : Promise.resolve({ ...PNG, data: (f as File).name }));

  it('says which files it could not read, and they take no room', async () => {
    const got = await readPictures([file('a.png'), file('b.pdf'), file('c.png')], 2, read);
    expect(got.pictures.map((p) => p.data)).toEqual(['a.png', 'c.png']);
    expect(got).toMatchObject({ unread: ['b.pdf'], tooMany: false });
  });

  it('stops at the most of a request', async () => {
    const got = await readPictures([file('a.png'), file('b.png'), file('c.png')], 2, read);
    expect(got.pictures).toHaveLength(2);
    expect(got.tooMany).toBe(true);
    expect(await readPictures([file('a.png')], 0, read)).toEqual({ pictures: [], unread: [], tooMany: true });
  });
});

describe('pastedPictures', () => {
  const paste = (files: File[], text = ''): Pick<DataTransfer, 'files' | 'getData'> => ({ files: files as unknown as FileList, getData: () => text });

  it('takes the images of a paste', () => {
    const shot = file('image.png');
    expect(pastedPictures(paste([shot, file('a.pdf', 'application/pdf')]))).toEqual([shot]);
  });

  it('leaves a text that brings a picture of itself as text', () => {
    expect(pastedPictures(paste([file('image.png')], 'A1\tB1'))).toEqual([]);
  });
});

it('knows what shows through, and writes long bytes as base64', () => {
  expect(isSeeThrough([0, 0, 0, 255, 0, 0, 0, 255])).toBe(false);
  expect(isSeeThrough([0, 0, 0, 255, 0, 0, 0, 254])).toBe(true);
  const bytes = new Uint8Array(100_000).fill(65);
  expect(base64Of(bytes)).toBe(btoa('A'.repeat(100_000)));
  expect(urlOf(PNG)).toBe('data:image/png;base64,AAAA');
});
