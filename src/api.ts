import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { encodeVp8, htmlToFrames, htmlToPdf, htmlToPng, type ImageType } from './browser.js';
import { encodeGif, encodeMp4, muxWebp, writeWebm } from './live-motion.js';
import { applyMotion, timelineDurationMs, type MotionOptions } from 'oak-format/engine/motion/index.js';
import { motionOptionsOf, pageMotionOf, scenePlayOf } from 'oak-format/engine/motion/options.js';
import { frameLoop, type FrameLoop, type ScenePlay } from 'oak-format/engine/motion-encode/loop.js';
import { diagramPageHtml, pagesHtml } from 'oak-format/engine/page.js';
import { exportTexts } from './i18n/export.js';
import { playTexts } from 'oak-format/engine/i18n/play.js';
import { asCase } from 'oak-format/engine/player/programs.js';
import { playerBar, withPlayer, type PagePlace } from './player/page/embed.js';
import { parsePages, renderPages } from './pages.js';
import { readSource } from './read-source.js';
import { standaloneSvg } from 'oak-format/engine/standalone-svg.js';
import { lookHtml, withoutIdleRules, type Look } from 'oak-format/engine/theme.js';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import type { ExportOptions } from './export-options.js';
import type { DiagramSpec, PagesSpec, RenderedDiagram } from 'oak-format/engine/types.js';

export const OUT_FORMATS = ['svg', 'png', 'webp', 'pdf', 'html'] as const;
type OutFormat = (typeof OUT_FORMATS)[number];

/** Animated exports: edges get a dash-flow loop of MOTION.seconds. */
export const MOTION_FORMATS = ['svg-animated', 'gif', 'webp-animated', 'webm', 'mp4'] as const;
export type MotionFormat = (typeof MOTION_FORMATS)[number];
export const RENDER_FORMATS = [...OUT_FORMATS, ...MOTION_FORMATS] as const;
export type RenderFormat = OutFormat | MotionFormat;

const SUFFIX: Record<RenderFormat, string> = {
  svg: '.svg',
  png: '.png',
  webp: '.webp',
  pdf: '.pdf',
  html: '.html',
  'svg-animated': '.animated.svg',
  gif: '.gif',
  'webp-animated': '.animated.webp',
  webm: '.webm',
  mp4: '.mp4',
};

/** Spec input from any supported file: .json, .oak, or an imported .mmd/.d2/.dsl. */
export function readSpecInput(path: string): unknown {
  return readSource(path).data;
}

export interface DiagramExport {
  spec: DiagramSpec;
  files: Partial<Record<RenderFormat, string>>;
  png?: Buffer;
  width: number;
  height: number;
  /** What the drawing could not show well, one line each. */
  warnings: string[];
}

type FrameFormat = Exclude<MotionFormat, 'svg-animated'>;

const isMotion = (f: RenderFormat): f is FrameFormat => f === 'gif' || f === 'webp-animated' || f === 'webm' || f === 'mp4';

/** The page as it is seen in a browser: what has a movement of its own moves, the actions of the file run, and the rest stays still. `scope`: the mark of its page when there are others. */
function withPageMotion(spec: DiagramSpec, rendered: RenderedDiagram, scope?: string): RenderedDiagram {
  const motion = pageMotionOf(spec);
  return { ...rendered, svg: applyMotion(rendered.svg, { ...motion, ...(scope !== undefined && motion.scene ? { scope } : {}) }) };
}

/** The same page, with its controls when there is something in the drawing to touch or to choose. */
async function withPageControls(spec: DiagramSpec, rendered: RenderedDiagram, place: PagePlace = {}): Promise<RenderedDiagram> {
  const [moving, bar] = [withPageMotion(spec, rendered, place.scope), await playerBar(spec, rendered, place)];
  return bar === undefined ? moving : { ...moving, legend: `${moving.legend}${bar}` };
}

/** GIF/WebP/WebM/MP4 of the animated sheet; video is always opaque, so it ignores a transparent background. Each frame set is captured once. */
async function writeMotion(
  html: string,
  loop: FrameLoop,
  play: ScenePlay,
  dashLoop: boolean,
  look: Look,
  scale: number,
  wanted: readonly FrameFormat[],
  path: (f: RenderFormat) => string,
  files: DiagramExport['files'],
): Promise<void> {
  const clear = look.background === 'transparent';
  const captured = new Map<string, Promise<Buffer[]>>();
  const frames = (transparent: boolean, type: ImageType): Promise<Buffer[]> => {
    const key = `${type}:${transparent}`;
    const known = captured.get(key);
    if (known) return known;
    const next = htmlToFrames(lookHtml(html, { ...look, background: transparent ? 'transparent' : 'solid', animated: dashLoop }), { selector: '.oak-sheet', scale, transparent, type, ...loop });
    captured.set(key, next);
    return next;
  };
  for (const f of wanted) {
    const out = path(f);
    if (f === 'gif') writeFileSync(out, encodeGif(await frames(clear, 'png'), loop.fps, clear, play));
    else if (f === 'webp-animated') writeFileSync(out, muxWebp(await frames(clear, 'webp'), loop.fps, play));
    else if (f === 'mp4') await encodeMp4(await frames(false, 'png'), loop.fps, out);
    else {
      const opaque = await frames(false, 'png');
      const video = await encodeVp8(opaque, loop.fps);
      writeWebm(video.chunks, video.width, video.height, opaque.length, loop.fps, out);
    }
    files[f] = out;
  }
}

const casesOf = (spec: DiagramSpec): string[] => (spec.scenarios ?? []).map(({ id }) => id);

function needsCase(scenario: string | undefined, specs: readonly DiagramSpec[]): void {
  const ids = specs.flatMap(casesOf);
  if (scenario !== undefined && !ids.includes(scenario)) throw new Error(playTexts().stage.noSuchCase(scenario, ids.join(', ')));
}

/** The diagram with what its animated files play. */
const playedSpec = (spec: DiagramSpec, { scenario }: ExportOptions): DiagramSpec => (scenario !== undefined && casesOf(spec).includes(scenario) ? asCase(spec, scenario) : spec);

async function writeDiagram(
  spec: DiagramSpec,
  rendered: RenderedDiagram,
  dir: string,
  name: string,
  formats: readonly RenderFormat[],
  options: ExportOptions,
): Promise<Omit<DiagramExport, 'spec'>> {
  const look: Look = { ...(options.theme ? { theme: options.theme } : {}), ...(options.background ? { background: options.background } : {}) };
  const page = diagramPageHtml(spec, rendered);
  const html = lookHtml(page, look);
  mkdirSync(dir, { recursive: true });
  const files: DiagramExport['files'] = {};
  const path = (f: RenderFormat): string => join(dir, `${name}${SUFFIX[f]}`);
  let png: Buffer | undefined;

  if (formats.includes('svg')) {
    files.svg = path('svg');
    writeFileSync(files.svg, standaloneSvg(rendered.svg, look));
  }
  const played = playedSpec(spec, options);
  const motionOf = (hover: boolean): MotionOptions => motionOptionsOf(played, { motion: options.motion, hover });
  if (formats.includes('svg-animated')) {
    files['svg-animated'] = path('svg-animated');
    const motion = motionOf(true);
    writeFileSync(files['svg-animated'], standaloneSvg(applyMotion(rendered.svg, motion), { ...look, animated: !motion.preset }));
  }
  if (formats.includes('html')) {
    files.html = path('html');
    writeFileSync(files.html, lookHtml(withoutIdleRules(withPlayer(diagramPageHtml(spec, await withPageControls(spec, rendered)))), look));
  }
  if (formats.includes('png')) {
    files.png = path('png');
    png = await htmlToPng(html, files.png, { selector: '.oak-sheet', scale: options.scale ?? 2, transparent: options.background === 'transparent' });
  }
  if (formats.includes('webp')) {
    files.webp = path('webp');
    await htmlToPng(html, files.webp, { type: 'webp', selector: '.oak-sheet', scale: options.scale ?? 2, transparent: options.background === 'transparent' });
  }
  if (formats.includes('pdf')) {
    files.pdf = path('pdf');
    await htmlToPdf(html, files.pdf, { fitSelector: '.oak-sheet' });
  }
  const motion = formats.filter(isMotion);
  if (motion.length > 0) {
    const frames = motionOf(false);
    const play = scenePlayOf(frames);
    const moving = diagramPageHtml(spec, { ...rendered, svg: applyMotion(rendered.svg, frames) });
    await writeMotion(moving, frameLoop(timelineDurationMs(rendered.svg, frames), play), play, !frames.preset, look, options.scale ?? 1, motion, path, files);
  }
  return { files, ...(png ? { png } : {}), width: rendered.width, height: rendered.height, warnings: rendered.warnings ?? [] };
}

/** The name of the files stays inside of the output folder: only `outDir` chooses where they go. */
function needsFileName(name: string): void {
  if (name.trim() === '' || /[/\\\u0000-\u001f]/.test(name)) throw new Error(exportTexts().badName(name));
}

export async function exportDiagram(input: unknown, outDir: string, name: string, formats: readonly RenderFormat[], options: ExportOptions = {}): Promise<DiagramExport> {
  needsFileName(name);
  const spec = parseDiagram(input);
  needsCase(options.scenario, [spec]);
  const rendered = await renderDiagram(spec);
  return { spec, ...(await writeDiagram(spec, rendered, resolve(outDir), name, formats, options)) };
}

interface PagesExport {
  doc: PagesSpec;
  /** One entry per page: its SVG/PNG files are named `<name>-<page id>`. */
  pages: (Omit<DiagramExport, 'spec'> & { id: string; name: string; spec: DiagramSpec })[];
  /** The tabbed HTML and the multi-page PDF of the whole document. */
  files: Partial<Record<'html' | 'pdf', string>>;
}

/** Exports a multi-page document: SVG/PNG per page, one tabbed HTML and one PDF with a page per diagram. */
export async function exportPages(
  input: unknown,
  baseDir: string,
  outDir: string,
  name: string,
  formats: readonly RenderFormat[],
  options: ExportOptions = {},
): Promise<PagesExport> {
  needsFileName(name);
  const doc = parsePages(input);
  const rendered = await renderPages(doc, baseDir);
  needsCase(options.scenario, rendered.map((p) => p.spec));
  const dir = resolve(outDir);
  const each = formats.filter((f) => f !== 'html' && f !== 'pdf');
  const pages: PagesExport['pages'] = [];
  for (const p of rendered) pages.push({ id: p.id, name: p.name, spec: p.spec, ...(await writeDiagram(p.spec, p.rendered, dir, `${name}-${p.id}`, each, options)) });
  mkdirSync(dir, { recursive: true });
  const pagesLook: Look = options.theme ? { theme: options.theme } : {};
  const files: PagesExport['files'] = {};
  if (formats.includes('html')) {
    files.html = join(dir, `${name}.html`);
    const moving = await Promise.all(rendered.map(async (p, i) => ({ ...p, rendered: await withPageControls(p.spec, p.rendered, { scope: `oak-p${i + 1}`, page: i + 1 }) })));
    writeFileSync(files.html, lookHtml(withoutIdleRules(withPlayer(pagesHtml(doc.title, moving))), pagesLook));
  }
  if (formats.includes('pdf')) {
    files.pdf = join(dir, `${name}.pdf`);
    await htmlToPdf(lookHtml(pagesHtml(doc.title, rendered), pagesLook), files.pdf);
  }
  return { doc, pages, files };
}

export function resolveFrom(base: string, path: string): string {
  return resolve(dirname(base), path);
}
