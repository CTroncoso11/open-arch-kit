import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import type { Page } from 'puppeteer-core';
import { exportDiagram, MOTION_FORMATS } from '../src/api.js';
import { closeBrowser, withPage } from '../src/browser.js';
import { sheetOf } from '../src/draw-source.js';
import { decodePng, type Rgba } from '../src/live-motion.js';
import { frameLoop, frameTimes, type ScenePlay } from 'oak-format/engine/motion-encode/loop.js';
import { MotionPresetSchema, type MotionBox, type MotionPreset } from 'oak-format/engine/motion/index.js';
import { buildScene, sceneSourceOf } from 'oak-format/engine/scene/index.js';
import { loopMoves } from 'oak-format/engine/scene/moves.js';
import type { DiagramSpec } from 'oak-format/engine/types.js';
import type { ScenePoint } from 'oak-format/engine/scene/types.js';
import { cropOf, halfColour, worstBlock } from './check-frames-diff.js';
import { LAB_PATH, startFrameLab, type FrameLabReply } from './check-frames-lab.js';
import { exampleFile } from './browser-lab.js';

/*
 * Compares what the player of the editor shows with what its canvas and each file show, at 0, 15, 50 and 75 % of the round and at its
 * last frame, and what the still file shows with the animated one before anything moves: npx tsx scripts/check-frames.ts [--preset build] [--page id] [--keep folder] [--port 4985] [file …]
 */

const PORT = '4985';
const DEFAULT_FILE = exampleFile('order-in-motion.oak');
/** Not only quarters: the dash of `pulse` repeats four times in its round and looks the same at each one. */
const PARTS = [0, 0.15, 0.5, 0.75] as const;
/** The largest part of a block of 16 pixels that may differ. */
const MAX_SHARE = 0.12;
/** How far a colour may be from the one of the editor: a GIF has 256 colours, and a video loses detail. */
const TOLERANCE = { svg: 24, canvas: 24, html: 24, gif: 48, 'webp-animated': 24, webm: 40, mp4: 40 } as const;
const VIDEOS: ReadonlySet<Kind> = new Set(['webm', 'mp4']);
const FRAME_FORMATS = MOTION_FORMATS.filter((format) => format !== 'svg-animated');
type FrameFormat = (typeof FRAME_FORMATS)[number];
const VIEW = { width: 1600, height: 1000, deviceScaleFactor: 1 };

/** What only the animated file has: its captions and what travels. */
const ONLY_MOVING = '.oak-caption, .oak-packet, .oak-cargo, .oak-mv, .oak-march';

type Kind = keyof typeof TOLERANCE;
type Shots = ReadonlyMap<number, Buffer>;
/** The numbers of some frames, each with its time. */
type Frames = ReadonlyMap<number, number>;

interface Sampled {
  name: string;
  kind: Kind;
  shots: Shots;
  /** Where the drawing starts in the image; missing when the image is only the drawing. */
  at?: ScenePoint;
}

const run = promisify(execFile);
const passed = (since: number): string => `${((performance.now() - since) / 1000).toFixed(1)} s`;

/** The frames at which each format is looked at. */
function samplesOf(loopMs: number, play: ScenePlay): { frames: Frames; fps: number } {
  const loop = frameLoop(loopMs, play);
  const times = frameTimes(loop);
  const last = times.length - 1;
  return { frames: new Map([...PARTS.map((part) => Math.min(last, Math.round(times.length * part))), last].map((frame) => [frame, times[frame] ?? 0])), fps: loop.fps };
}

const SEEK = `(ms) => { for (const a of document.getAnimations()) { a.pause(); a.currentTime = ms; } }`;
const ADD_FONTS = `async (css) => { const style = document.createElementNS('http://www.w3.org/2000/svg', 'style'); style.textContent = css; document.documentElement.append(style); await Promise.all([...document.fonts].map((font) => font.load().catch(() => undefined))); }`;
const BOX = `(selector) => { const r = document.querySelector(selector).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; }`;

async function eachFrame(frames: Frames, look: (ms: number, frame: number) => Promise<Uint8Array>): Promise<Shots> {
  const shots = new Map<number, Buffer>();
  for (const [frame, ms] of frames) shots.set(frame, Buffer.from(await look(ms, frame)));
  return shots;
}

/** A file opened by itself in a browser, stopped at each time. An SVG brings no fonts, so it gets those of the editor: a letter of another font is not a difference of time. */
function shotsOfFile(file: string, selector: string | undefined, fonts: string, frames: Frames, without = ''): Promise<{ shots: Shots; at: ScenePoint }> {
  return withPage(async (page) => {
    await page.setViewport(VIEW);
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
    await page.goto(pathToFileURL(file).href, { waitUntil: 'networkidle0' });
    await page.evaluate(`(${ADD_FONTS})(${JSON.stringify(fonts)})`);
    const boxOf = async (of: string): Promise<MotionBox> => (await page.evaluate(`(${BOX})(${JSON.stringify(of)})`)) as MotionBox;
    if (without) await page.evaluate(`document.querySelectorAll(${JSON.stringify(without)}).forEach((el) => el.remove())`);
    const clip = await boxOf(selector ?? 'svg');
    const inner = await boxOf(selector ? `${selector} > svg` : 'svg');
    const shots = await eachFrame(frames, async (ms) => {
      await page.evaluate(`(${SEEK})(${ms})`);
      return page.screenshot({ clip, captureBeyondViewport: true });
    });
    return { shots, at: { x: inner.x - clip.x, y: inner.y - clip.y } };
  });
}

async function shotsOfVideo(file: string, frames: Frames, dir: string): Promise<Shots> {
  await mkdir(dir, { recursive: true });
  const wanted = [...frames.keys()].map((frame) => `eq(n\\,${frame})`).join('+');
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-vf', `select=${wanted}`, '-fps_mode', 'passthrough', '-pix_fmt', 'rgb24', join(dir, '%d.png')], { windowsHide: true });
  const shots = new Map<number, Buffer>();
  for (const [i, frame] of [...frames.keys()].entries()) shots.set(frame, await readFile(join(dir, `${i + 1}.png`)));
  return shots;
}

/** What the editor shows in its player, and the files that it saves; its browser may not write all of them. */
async function shotsOfEditor(page: Page, lab: string, source: { file: string; text: string; page?: string; preset?: MotionPreset }): Promise<{ reply: FrameLabReply; shots: Shots; canvas: Shots; saved: Map<FrameFormat, Buffer> }> {
  await page.setViewport(VIEW);
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err instanceof Error ? err.message : String(err)));
  await page.goto(lab, { waitUntil: 'load', timeout: 60_000 });
  await page.waitForFunction('Boolean(globalThis.__oakFrames)', { timeout: 60_000 }).catch((err: unknown) => {
    throw new Error(`the page of the editor did not start: ${errors.join('; ')}`, { cause: err });
  });
  const reply = (await page.evaluate(`globalThis.__oakFrames.open(${JSON.stringify(source)})`)) as FrameLabReply;
  const { frames } = samplesOf(reply.loopMs, reply);
  const stage = await page.$('#stage');
  if (!stage) throw new Error('the page of the editor has no stage');
  const canvas = new Map<number, Buffer>();
  const shots = await eachFrame(frames, async (ms, frame) => {
    await page.evaluate(`globalThis.__oakFrames.seek(${ms})`);
    if (reply.canvas) canvas.set(frame, Buffer.from(await page.screenshot({ clip: reply.canvas, captureBeyondViewport: true })));
    return stage.screenshot();
  });
  const saved = new Map<FrameFormat, Buffer>();
  for (const format of FRAME_FORMATS) {
    const file = (await page.evaluate(`globalThis.__oakFrames.save(${JSON.stringify(format)})`)) as string | undefined;
    if (file) saved.set(format, Buffer.from(file, 'base64'));
  }
  return { reply, shots, canvas, saved };
}

/** A frame without the sheet that is around its drawing, which is as big as the one of the editor. */
function drawingOf({ name, shots, at }: Sampled, frame: number, like?: Rgba): Rgba {
  const shot = shots.get(frame);
  if (!shot) throw new Error(`${name} has no frame ${frame}`);
  const image = decodePng(shot);
  return at && like ? cropOf(image, { ...at, width: like.width, height: like.height }) : image;
}

/** Whether every piece starts the round as the still drawing has it. A piece that a later step shows starts hidden. */
function startsStill(svg: string, spec: DiagramSpec): boolean {
  const source = sceneSourceOf(spec);
  if (!source) return true;
  const scene = buildScene(svg, source, 'scene');
  const rests = new Map(scene.pieces.map((piece) => [piece.index, piece]));
  const isRest = (index: number, property: string, value: unknown): boolean => property === 'drawn' ? value === 1 : Object.entries(rests.get(index)?.rest ?? {}).some(([key, rest]) => key === property && JSON.stringify(rest) === JSON.stringify(value));
  return (
    scene.tracks.every(({ piece, property, points }) => isRest(piece, property, points[0]?.value)) &&
    scene.loops.every((loop) => loop.pieces.every((index) => {
      const piece = rests.get(index);
      return !piece || loopMoves(loop, piece).every(([property, { points }]) => isRest(index, property, points[0]?.value));
    }))
  );
}

async function checkFile(file: string, lab: string, options: { preset?: MotionPreset; page?: string; keep?: string }): Promise<boolean> {
  const started = performance.now();
  const text = await readFile(file, 'utf8');
  const request = { file: basename(file), text, ...(options.page ? { page: options.page } : {}) };
  const work = await mkdtemp(join(tmpdir(), 'oak-check-frames-'));
  try {
    const { spec, rendered } = await sheetOf({ ...request, file }, dirname(file), false);
    const [editor, made] = await Promise.all([
      withPage((page) => shotsOfEditor(page, lab, { ...request, ...(options.preset ? { preset: options.preset } : {}) })),
      exportDiagram(spec, work, 'out', ['svg', 'svg-animated', 'html', ...FRAME_FORMATS], options.preset ? { motion: options.preset } : {}),
    ]);
    const { loopMs, scene, fonts } = editor.reply;
    const { frames, fps } = samplesOf(loopMs, editor.reply);
    /** The page plays what the file says of itself, whatever preset is asked for. */
    const inPage = scene && !options.preset;
    const { svg: still, 'svg-animated': svg, html } = made.files;
    if (!still || !svg || !html) throw new Error('a file was not made');
    const [svgShots, page] = await Promise.all([shotsOfFile(svg, undefined, fonts, frames), shotsOfFile(html, '.oak-sheet', fonts, frames)]);
    const videos = await Promise.all(
      FRAME_FORMATS.flatMap((kind) => {
        const file = made.files[kind];
        if (!file) throw new Error(`the ${kind} file was not made`);
        const bytes = editor.saved.get(kind);
        const ownFile = join(work, `editor-${basename(file)}`);
        return [
          shotsOfVideo(file, frames, join(work, kind)).then((shots): Sampled => ({ name: kind, kind, shots, at: page.at })),
          ...(bytes ? [writeFile(ownFile, bytes).then(() => shotsOfVideo(ownFile, frames, join(work, `editor-${kind}`))).then((shots): Sampled => ({ name: `${kind} (editor)`, kind, shots, at: page.at }))] : []),
        ];
      }),
    );
    const reference: Sampled = { name: 'editor', kind: 'svg', shots: editor.shots };
    const others: Sampled[] = [
      ...(scene ? [{ name: 'canvas', kind: 'canvas' as const, shots: editor.canvas }] : []),
      { name: 'svg', kind: 'svg', shots: svgShots.shots },
      ...(inPage ? [{ name: 'html', kind: 'html' as const, ...page }] : []),
      ...videos,
    ];
    const missing = FRAME_FORMATS.filter((format) => !editor.saved.has(format));
    console.log(`\n${basename(file)}: ${loopMs} ms, ${fps} fps${inPage ? '' : `, ${scene ? 'with a preset of its own' : 'without a scene'}: the HTML does not play it and is not compared`}`);
    if (missing.length > 0) console.log(`  not saved by this browser, so not compared: ${missing.join(', ')}`);
    const bad: string[] = [];
    const first = drawingOf(reference, 0);
    let moves = false;
    for (const [frame, ms] of frames) {
      const seen = drawingOf(reference, frame);
      moves ||= worstBlock(first, seen, TOLERANCE.svg).share > MAX_SHARE;
      const cells = others.map((other) => {
        const like = VIDEOS.has(other.kind) ? halfColour(seen, other.at ?? { x: 0, y: 0 }) : seen;
        const { share, x, y } = worstBlock(like, drawingOf(other, frame, seen), TOLERANCE[other.kind]);
        const isBad = share > MAX_SHARE;
        if (isBad) bad.push(`${other.name} at ${ms} ms: block (${x}, ${y})`);
        return `${other.name} ${(share * 100).toFixed(0)} %${isBad ? ' <<' : ''}`;
      });
      console.log(`  ${String(ms).padStart(6)} ms  ${cells.join('   ')}`);
    }
    const isScene = scene && (options.preset ?? spec.animate?.preset ?? 'scene') === 'scene';
    if (isScene && startsStill(rendered.svg, spec)) {
      const [before, start] = await Promise.all([still, svg].map((path) => shotsOfFile(path, undefined, fonts, new Map([[0, 0]]), ONLY_MOVING)));
      const [stillImage, startImage] = [before, start].map((shot) => decodePng(shot?.shots.get(0) ?? Buffer.alloc(0)));
      if (!stillImage || !startImage) throw new Error('the still file has no image');
      const { share, x, y } = worstBlock(stillImage, cropOf(startImage, { x: 0, y: 0, width: stillImage.width, height: stillImage.height }), TOLERANCE.svg);
      if (share > MAX_SHARE) bad.push(`the still file is not as the animated one before it moves: block (${x}, ${y})`);
      console.log(`  still file and first frame ${(share * 100).toFixed(0)} %`);
    } else if (isScene) console.log('  still file: not compared, something starts hidden or changed');
    if (!moves) bad.push('nothing moves at these times, so the comparison proves nothing');
    if (options.keep) {
      const dir = join(resolve(options.keep), basename(file, extname(file)));
      await mkdir(dir, { recursive: true });
      for (const { name, shots } of [reference, ...others]) for (const [frame, shot] of shots) await writeFile(join(dir, `${frame}-${name.replace(/\W+/g, '-')}.png`), shot);
      console.log(`  images in ${dir}`);
    }
    console.log(bad.length === 0 ? `  the same in all (${passed(started)})` : `  DIFFERENT (${passed(started)}):\n    ${bad.join('\n    ')}`);
    return bad.length === 0;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { preset: { type: 'string' }, page: { type: 'string' }, keep: { type: 'string' }, port: { type: 'string', default: PORT } } });
  const preset = values.preset === undefined ? undefined : MotionPresetSchema.parse(values.preset);
  const lab = await startFrameLab(Number(values.port));
  try {
    let same = true;
    for (const file of positionals.length > 0 ? positionals : [DEFAULT_FILE]) {
      same = (await checkFile(resolve(file), `http://127.0.0.1:${values.port}${LAB_PATH}`, { ...(preset ? { preset } : {}), ...(values.page ? { page: values.page } : {}), ...(values.keep ? { keep: values.keep } : {}) })) && same;
    }
    return same ? 0 : 1;
  } finally {
    await closeBrowser();
    await lab.close();
  }
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(err instanceof Error ? (err.stack ?? err.message) : String(err));
    process.exit(1);
  },
);
