import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyMotion, timelineDurationMs } from 'oak-format/engine/motion/index.js';
import { motionOptionsOf } from 'oak-format/engine/motion/options.js';
import { diagramPageHtml } from 'oak-format/engine/page.js';
import { asCase } from 'oak-format/engine/player/programs.js';
import { lookHtml, type ExportTheme } from 'oak-format/engine/theme.js';
import type { DiagramSpec, RenderedDiagram } from 'oak-format/engine/types.js';
import { htmlToFrames, htmlToPng } from '../browser.js';
import type { JsonObject } from '../model/index.js';
import { drawingFor, smallNote, type Look, type LookOptions } from './look-drawing.js';

/** A longer side is made smaller by whoever looks at the image, and only costs more. */
const LONGEST_SIDE = 2400;
const MAX_SCALE = 2;
const SHEET = '.oak-sheet';

/** The drawing when its case ends, taken from its movement at that instant. */
async function endOfCase(spec: DiagramSpec, rendered: RenderedDiagram, theme: ExportTheme | undefined, scale: number): Promise<Buffer> {
  const motion = motionOptionsOf(spec, { hover: false });
  const seconds = timelineDurationMs(rendered.svg, motion) / 1000;
  const html = lookHtml(diagramPageHtml(spec, { ...rendered, svg: applyMotion(rendered.svg, motion) }), { theme });
  const [start, end] = await htmlToFrames(html, { selector: SHEET, scale, transparent: false, fps: 1 / Math.max(seconds, 1), seconds, once: true });
  const png = end ?? start;
  if (!png) throw new Error('The image of the scenario could not be made.');
  return png;
}

/** The whole drawing, still. The browser writes a file, which goes away with its folder. */
async function stillOf(spec: DiagramSpec, rendered: RenderedDiagram, theme: ExportTheme | undefined, scale: number): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), 'open-arch-kit-look-'));
  try {
    return await htmlToPng(lookHtml(diagramPageHtml(spec, rendered), { theme }), join(dir, 'look.png'), { selector: SHEET, scale });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** The image of a document that lives in no file, and what the drawing says about it. */
export async function lookAt(doc: JsonObject, name: string, options: LookOptions = {}): Promise<Look> {
  const { scenario, theme } = options;
  const { spec, rendered, data } = await drawingFor(doc, name, options);
  const { width, height } = rendered;
  const scale = Math.min(MAX_SCALE, LONGEST_SIDE / Math.max(width, height));
  const png = scenario === undefined ? await stillOf(spec, rendered, theme, scale) : await endOfCase(asCase(spec, scenario), rendered, theme, scale);
  return { png, data: { ...data, ...smallNote(scale) } };
}
