export interface Mp4Writer {
  add(width: number, height: number, data: ArrayBuffer): Promise<void>;
  finish(): Promise<Uint8Array>;
}

interface AvcLevel {
  maxMacroblocks: number;
  maxBitrate: number;
  level: number;
}

const AVC_LEVELS: readonly AvcLevel[] = [
  { maxMacroblocks: 99, maxBitrate: 64000, level: 0x0a },
  { maxMacroblocks: 396, maxBitrate: 192000, level: 0x0b },
  { maxMacroblocks: 396, maxBitrate: 384000, level: 0x0c },
  { maxMacroblocks: 396, maxBitrate: 768000, level: 0x0d },
  { maxMacroblocks: 396, maxBitrate: 2000000, level: 0x14 },
  { maxMacroblocks: 792, maxBitrate: 4000000, level: 0x15 },
  { maxMacroblocks: 1620, maxBitrate: 4000000, level: 0x16 },
  { maxMacroblocks: 1620, maxBitrate: 10000000, level: 0x1e },
  { maxMacroblocks: 3600, maxBitrate: 14000000, level: 0x1f },
  { maxMacroblocks: 5120, maxBitrate: 20000000, level: 0x20 },
  { maxMacroblocks: 8192, maxBitrate: 20000000, level: 0x28 },
  { maxMacroblocks: 8192, maxBitrate: 50000000, level: 0x29 },
  { maxMacroblocks: 8704, maxBitrate: 50000000, level: 0x2a },
  { maxMacroblocks: 22080, maxBitrate: 135000000, level: 0x32 },
  { maxMacroblocks: 36864, maxBitrate: 240000000, level: 0x33 },
  { maxMacroblocks: 36864, maxBitrate: 240000000, level: 0x34 },
  { maxMacroblocks: 139264, maxBitrate: 240000000, level: 0x3c },
  { maxMacroblocks: 139264, maxBitrate: 480000000, level: 0x3d },
  { maxMacroblocks: 139264, maxBitrate: 800000000, level: 0x3e },
];

function isWebKit(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav: { vendor?: string; userAgent: string } = navigator;
  return /apple/i.test(nav.vendor ?? '') || (/AppleWebKit/.test(nav.userAgent) && !/Chrome/.test(nav.userAgent)) || /\b(iPad|iPhone|iPod)\b/.test(nav.userAgent);
}

/** The exact H.264 codec string mediabunny selects for a high-quality AVC frame of this size. */
function avcCodecString(width: number, height: number): string {
  const webkit = isWebKit();
  const profile = webkit ? 0x42 : 0x64;
  const compatibility = webkit ? '40' : '00';
  const macroblocks = Math.ceil(width / 16) * Math.ceil(height / 16);
  const factor = 0.3 * Math.exp(2.5538 * 0.75);
  const bitrate = Math.ceil((3_000_000 * Math.pow((width * height) / (1920 * 1080), 0.95) * factor) / 1000) * 1000;
  const row = AVC_LEVELS.find((item) => macroblocks <= item.maxMacroblocks && bitrate <= item.maxBitrate) ?? AVC_LEVELS[AVC_LEVELS.length - 1];
  const level = (row?.level ?? 0x3e).toString(16).padStart(2, '0');
  return `avc1.${profile.toString(16).padStart(2, '0')}${compatibility}${level}`;
}

/** True when this browser has WebCodecs and can encode H.264 with the profile the MP4 export asks for at this size. */
export async function supportsMp4(width = 640, height = 360): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined') return false;
  try {
    const evenWidth = width - (width % 2);
    const evenHeight = height - (height % 2);
    if (evenWidth <= 0 || evenHeight <= 0) return false;
    const support = await VideoEncoder.isConfigSupported({
      codec: avcCodecString(evenWidth, evenHeight),
      width: evenWidth,
      height: evenHeight,
    });
    return support.supported === true;
  } catch {
    return false;
  }
}

/** An MP4 writer that takes RGBA frames one at a time; mediabunny is imported only when this is called. */
export async function createMp4Encoder(fps: number): Promise<Mp4Writer> {
  const { Output, Mp4OutputFormat, BufferTarget, CanvasSource, Quality } = await import('mediabunny');
  let target: InstanceType<typeof BufferTarget> | undefined;
  let output: InstanceType<typeof Output> | undefined;
  let source: InstanceType<typeof CanvasSource> | undefined;
  let canvas: OffscreenCanvas | undefined;
  let ctx: OffscreenCanvasRenderingContext2D | undefined;
  let image: ImageData | undefined;
  let frameWidth = 0;
  let frameHeight = 0;
  let count = 0;

  const start = async (width: number, height: number): Promise<void> => {
    frameWidth = width;
    frameHeight = height;
    const canvasWidth = width - (width % 2);
    const canvasHeight = height - (height % 2);
    if (canvasWidth <= 0 || canvasHeight <= 0) throw new Error('the video frame is empty');
    canvas = new OffscreenCanvas(canvasWidth, canvasHeight);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('the video canvas has no 2d context');
    ctx = context;
    image = ctx.createImageData(width, height);
    const bufferTarget = new BufferTarget();
    const next = new Output({ format: new Mp4OutputFormat(), target: bufferTarget });
    const videoSource = new CanvasSource(canvas, { codec: 'avc', quality: new Quality('high') });
    next.addVideoTrack(videoSource, { frameRate: fps });
    await next.start();
    target = bufferTarget;
    output = next;
    source = videoSource;
  };

  return {
    async add(width, height, data) {
      if (!output) await start(width, height);
      if (!ctx || !image || !source) throw new Error('the MP4 encoder is not ready');
      if (width !== frameWidth || height !== frameHeight) throw new Error('the video frame size changed');
      image.data.set(new Uint8ClampedArray(data));
      ctx.putImageData(image, 0, 0);
      await source.add(count / fps, 1 / fps);
      count++;
    },
    async finish() {
      if (!output || !target) throw new Error('the MP4 has no frames');
      await output.finalize();
      const buffer = target.buffer;
      if (!buffer) throw new Error('the MP4 has no data');
      return new Uint8Array(buffer);
    },
  };
}
