import type { ImagePart } from '../../../../src/assist/chat.ts';

export const PICTURES_MAX = 4;
/** Longer sides are made smaller by the services themselves, so the rest would only cost time. */
export const SIDE_MAX = 1568;
const JPEG_QUALITY = 0.9;
const CHUNK = 0x8000;

export interface Size {
  width: number;
  height: number;
}

/** The size that fits, with the same shape; a small picture stays as it is. */
export function fitted({ width, height }: Size): Size {
  const by = Math.min(1, SIDE_MAX / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * by)), height: Math.max(1, Math.round(height * by)) };
}

/** Whether some of the pixels (red, green, blue, alpha…) let the paper through. */
export function isSeeThrough(pixels: ArrayLike<number>): boolean {
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i] !== 255) return true;
  return false;
}

export function base64Of(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += CHUNK) text += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(text);
}

export const urlOf = ({ media, data }: ImagePart): string => `data:${media};base64,${data}`;

/** An image element reads all that the browser can show, HEIC photos too where it can, and turns them as they were taken. */
async function decoded(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The file as a model takes it: at most `SIDE_MAX` on its long side, jpeg, or png when something shows through it. Fails when the browser cannot read it. */
export async function pictureOf(file: Blob): Promise<ImagePart> {
  const image = await decoded(file);
  if (image.naturalWidth === 0 || image.naturalHeight === 0) throw new Error('empty image');
  const { width, height } = fitted({ width: image.naturalWidth, height: image.naturalHeight });
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, width, height);
  const media = isSeeThrough(ctx.getImageData(0, 0, width, height).data) ? 'image/png' : 'image/jpeg';
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, media, JPEG_QUALITY));
  if (!blob) throw new Error('no image');
  return { type: 'image', media, data: base64Of(new Uint8Array(await blob.arrayBuffer())) };
}

export interface ReadPictures {
  pictures: ImagePart[];
  /** The names of the files that are not an image for this browser. */
  unread: string[];
  /** There were more than the ones that fit. */
  tooMany: boolean;
}

/** Reads the files that fit in a request that has room for `room` more. */
export async function readPictures(files: readonly File[], room: number, read: (file: Blob) => Promise<ImagePart> = pictureOf): Promise<ReadPictures> {
  const pictures: ImagePart[] = [];
  const unread: string[] = [];
  for (const [i, file] of files.entries()) {
    if (pictures.length >= room) return { pictures, unread, tooMany: i < files.length };
    try {
      pictures.push(await read(file));
    } catch {
      unread.push(file.name);
    }
  }
  return { pictures, unread, tooMany: false };
}

/** The images of a paste. A table or a text can come with a picture of itself: then the text is what is wanted. */
export function pastedPictures(data: Pick<DataTransfer, 'files' | 'getData'>): File[] {
  return data.getData('text/plain') === '' ? [...data.files].filter((file) => file.type.startsWith('image/')) : [];
}
