import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ViteDevServer } from 'vite';
import type { MotionBox } from 'oak-format/engine/motion/index.js';
import { ROOT } from './browser-lab.js';

/* A page with the player and the exporter of the editor, as Vite serves them, to look at them without the rest of the editor. */

const WEB = join(ROOT, 'web');
const PAGE_ID = '/__frames/page.js';
export const LAB_PATH = '/__frames/';

export interface FrameLabReply {
  loopMs: number;
  /** The drawing has actions or animations of its own. */
  scene: boolean;
  /** It plays one time. */
  once: boolean;
  /** The fonts of the drawing, as CSS with everything inside. */
  fonts: string;
  /** Where the canvas shows the drawing while its time cursor is used; only for a drawing with a scene. */
  canvas?: MotionBox;
}

const HTML = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Oak frames</title><style>body{margin:0;background:#fff}#stage{position:relative}#stage iframe{position:absolute;inset:0;width:100%;height:100%;border:0}#canvas{display:block;border:0}</style></head><body><div id="stage"></div><script type="module" src="${PAGE_ID}"></script></body></html>`;

const PAGE = `
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { drawing } from '/src/drawing/index.ts';
import { FRAME_CSS } from '/src/components/canvas/css.ts';
import { visualSvg } from '/src/components/canvas/dom.ts';
import { mountScene } from '/src/components/canvas/player/scene-stage.ts';
import { PlaybackFrame } from '/src/components/canvas/player/PlaybackFrame.tsx';
import { playableSvg } from '/src/components/canvas/player/stage.ts';
import { fontFaceCss } from '/src/export/local/fonts.ts';
import { exportMotion } from '/src/export/local/motion.ts';
import { supportedFormats } from '/src/export/local/support.ts';

let playback;
let sheet;
let request;
let cursor;
const painted = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));

async function canvas(fonts) {
  const { html } = await drawing.preview(request.file, request.text, request.page);
  const frame = document.createElement('iframe');
  frame.id = 'canvas';
  frame.width = '4000';
  frame.height = '3000';
  await new Promise((loaded) => {
    frame.onload = loaded;
    frame.srcdoc = html;
    document.body.append(frame);
  });
  const doc = frame.contentDocument;
  const style = doc.createElement('style');
  style.textContent = FRAME_CSS + fonts;
  doc.head.append(style);
  doc.body.classList.add('oak-free');
  await Promise.all([...doc.fonts].map((font) => font.load().catch(() => undefined)));
  cursor = mountScene(visualSvg(doc), sheet.svg);
  const host = doc.querySelector('.oak-scene').getBoundingClientRect();
  const at = frame.getBoundingClientRect();
  return { x: at.x + host.x + scrollX, y: at.y + host.y + scrollY, width: host.width, height: host.height };
}

async function open({ file, text, page, preset }) {
  request = { file, text, ...(page ? { page } : {}), options: preset ? { motion: preset } : {} };
  sheet = await drawing.sheet({ ...request, format: 'svg-animated' });
  const root = new DOMParser().parseFromString(sheet.svg, 'image/svg+xml').documentElement;
  const stage = document.getElementById('stage');
  stage.style.width = root.getAttribute('width') + 'px';
  stage.style.height = root.getAttribute('height') + 'px';
  const fonts = await fontFaceCss();
  const url = URL.createObjectURL(new Blob([playableSvg(sheet.svg, 'full', fonts)], { type: 'image/svg+xml' }));
  const timeline = sheet.timeline ?? { totalMs: sheet.loopMs || 2000, loop: true, steps: [] };
  playback = await new Promise((onReady) => createRoot(stage).render(createElement(PlaybackFrame, { url, title: 'player', timeline, onReady })));
  playback.pause();
  await stage.querySelector('iframe').contentDocument.fonts.ready;
  const scene = sheet.scene === true;
  return { loopMs: sheet.loopMs, scene, once: sheet.once === true, fonts, ...(scene ? { canvas: await canvas(fonts) } : {}) };
}

async function seek(ms) {
  playback.seek(ms);
  cursor?.seek(ms);
  await painted();
}

async function save(format) {
  if (!(await supportedFormats()).has(format)) return undefined;
  const { html, loopMs, scene, once } = await drawing.sheet({ ...request, format });
  const blob = await exportMotion(format, html, loopMs, { scale: 1, transparent: false, ...(scene ? { scene } : {}), ...(once ? { once } : {}) });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

globalThis.__oakFrames = { open, seek, save };
`;

type Vite = Pick<typeof import('vite'), 'createServer'>;

/** Vite belongs to the packages of web/, out of the reach of an import from here. */
const loadVite = async (): Promise<Vite> => (await import(pathToFileURL(join(WEB, 'node_modules', 'vite', 'dist', 'node', 'index.js')).href)) as Vite;

export async function startFrameLab(port: number): Promise<ViteDevServer> {
  const { createServer } = await loadVite();
  const server = await createServer({
    root: WEB,
    configFile: join(WEB, 'vite.config.ts'),
    cacheDir: join(tmpdir(), 'oak-check-frames-vite'),
    logLevel: 'error',
    server: { host: '127.0.0.1', port, strictPort: true, hmr: false, watch: null },
    optimizeDeps: { entries: ['src/drawing/worker.ts', 'src/export/actions.ts', 'src/components/canvas/player/PlaybackFrame.tsx'], include: ['react', 'react-dom/client'] },
    plugins: [
      {
        name: 'oak-frame-lab',
        resolveId: (id) => (id === PAGE_ID ? id : undefined),
        load: (id) => (id === PAGE_ID ? PAGE : undefined),
        configureServer(dev) {
          dev.middlewares.use((req, res, next) => {
            if (req.url !== LAB_PATH) return next();
            dev.transformIndexHtml(LAB_PATH, HTML).then((html) => {
              res.setHeader('content-type', 'text/html; charset=utf-8');
              res.end(html);
            }, next);
          });
        },
      },
    ],
  });
  return server.listen();
}
