import type { ExportFormat } from '../../api/schemas';
import { supportsMp4 } from './mp4';

export interface FormatProbeSize {
  width: number;
  height: number;
}

/** Formats a browser can always write without extra support. */
const ALWAYS: readonly ExportFormat[] = ['png', 'svg', 'svg-animated', 'pdf', 'gif'];

/** True when a 1×1 canvas writes back an image/webp blob. */
function canWriteWebp(): Promise<boolean> {
  return new Promise((resolve) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    canvas.toBlob((blob) => resolve(blob?.type === 'image/webp'), 'image/webp');
  });
}

async function supportsCodec(codec: string, width = 640, height = 360): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined') return false;
  try {
    const support = await VideoEncoder.isConfigSupported({ codec, width, height });
    return support.supported === true;
  } catch {
    return false;
  }
}

async function probe(size?: FormatProbeSize): Promise<ReadonlySet<ExportFormat>> {
  const formats = new Set<ExportFormat>(ALWAYS);
  if (await canWriteWebp()) {
    formats.add('webp');
    formats.add('webp-animated');
  }
  const webmWidth = size ? size.width + (size.width % 2) : 640;
  const webmHeight = size ? size.height + (size.height % 2) : 360;
  if (await supportsCodec('vp8', webmWidth, webmHeight)) formats.add('webm');
  if (await supportsMp4(size?.width, size?.height)) formats.add('mp4');
  return formats;
}

let cached: Promise<ReadonlySet<ExportFormat>> | undefined;

/** The export formats this browser can write; without a size the answer is checked once and cached. */
export function supportedFormats(size?: FormatProbeSize): Promise<ReadonlySet<ExportFormat>> {
  if (size) return probe(size);
  cached ??= probe();
  return cached;
}
