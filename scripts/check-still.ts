import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium, firefox, webkit, type Page } from 'playwright';
import { exportDiagram } from '../src/api.js';
import { decodePng, type Rgba } from '../src/live-motion.js';
import { ARCH_KINDS, ARCH_VARIANTS, CLASS_KINDS, ER_KINDS, FLOW_KINDS, FREE_SHAPE_KINDS, STATE_KINDS } from 'oak-format/engine/model/kinds.js';
import { FORMAT_MAX } from 'oak-format/engine/model/look/rules.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import type { MotionBox } from 'oak-format/engine/motion/index.js';
import { cropOf, worstBlock } from './check-frames-diff.js';

/*
 * Every kind of box with every look and every property that moves: its animated SVG has to start as its still one, because an animation
 * paints with its own table of the colours of the theme (scene/usual-look of oak-format).
 * npx tsx scripts/check-still.ts [--engine chromium] [--theme light,dark] [--type flow,er] [--look plain,grad]
 */

const ENGINES = { chromium, firefox, webkit } as const;
const THEMES = ['light', 'dark', 'print'] as const;
const CELL = { width: 220, height: 170, columns: 14 } as const;
/** What is outside of a box and is of it: its shadow. */
const AROUND = 14;
const TOLERANCE = 24;
/** The largest part of a block of 16 pixels that may differ. A shadow that moves is a copy with steps of blur, and a turned layer smooths its edges again. */
const MAX_SHARE = 0.06;
const MAX_SHARE_COPY = 0.18;
const COPIES: readonly string[] = ['shadow', 'place'];
/** How many times a sheet that looks wrong is looked at. */
const LOOKS = 5;

const BOX_MOTIONS: Record<string, JsonObject> = {
  fill: { fill: '#88ccee' },
  ink: { textColor: '#ff0000' },
  stroke: { stroke: '#ff0000' },
  weight: { weight: 6 },
  radius: { radius: 30 },
  shadow: { shadowX: 10, shadowOpacity: 1 },
  place: { x: 10, rotate: 20, scale: 1.2, opacity: 0.5 },
};
const { fill: _fill, ink: _ink, stroke: _stroke, ...bothMotions } = BOX_MOTIONS;
const SHAPE_MOTIONS: Record<string, JsonObject> = { ...bothMotions, color: { color: '#ff0000' } };

const BOX_LOOKS: Record<string, JsonObject> = {
  plain: {},
  light: { fill: '#fde8e8' },
  dark: { fill: '#123456' },
  grad: { fill: '#fde8e8', fillTo: '#c33c00' },
  graddark: { fill: '#123456', fillTo: '#331100' },
  gradusual: { fillTo: '#e3f4e1' },
  palette: { fill: 'green', stroke: 'red' },
  wide: { weight: 5 },
  dash: { dash: [6, 3], weight: 3 },
  dotted: { line: 'dotted' },
  radius: { radius: 14 },
  shadow: { shadow: 'deep', shadowColor: '#ff0000' },
  turned: { rotate: 25 },
  ink: { textColor: '#0000ff' },
};
const SHAPE_LOOKS: Record<string, JsonObject> = {
  plain: {},
  fill: { fill: true },
  green: { fill: true, color: 'green' },
  own: { fill: true, color: '#7c3aed' },
  wide: { weight: 5 },
  dash: { dash: [6, 3], weight: 3 },
  shadow: { shadow: 'deep', fill: true },
  turned: { rotate: 25 },
};

interface Sheet {
  bases: JsonObject[];
  looks: Record<string, JsonObject>;
  motions: Record<string, JsonObject>;
  diagram: (boxes: JsonObject[]) => JsonObject;
}

const STATUSES = ['exist', 'open', 'prop', 'risk'];
const COLUMNS = [{ name: 'id', type: 'uuid', key: 'pk' }, { name: 'n', type: 'int' }];
const boxes = (bases: JsonObject[], diagram: Sheet['diagram']): Sheet => ({ bases, looks: BOX_LOOKS, motions: BOX_MOTIONS, diagram });

const SHEETS: Record<string, Sheet> = {
  flow: boxes(
    [...FLOW_KINDS.map((kind) => ({ kind, label: 'Texto', sub: 'abajo' })), ...STATUSES.map((status) => ({ label: 'Texto', sub: 'abajo', status, icon: 'db' }))],
    (nodes) => ({ type: 'flow', nodes, edges: [] }),
  ),
  architecture: boxes(
    [
      ...ARCH_KINDS.map((kind) => ({ kind, title: 'Texto', stereotype: 'abajo', lines: ['una línea'] })),
      ...ARCH_VARIANTS.map((variant) => ({ variant, title: 'Texto', stereotype: 'abajo', icon: 'db', lines: ['una'] })),
      ...STATUSES.map((status) => ({ title: 'Texto', stereotype: 'abajo', status, tech: 'react' })),
      { title: 'Tres D', stereotype: 'x', box3d: true },
    ],
    (nodes) => ({ type: 'architecture', nodes, edges: [] }),
  ),
  er: boxes(
    [...ER_KINDS.map((kind) => ({ kind, label: 'Texto', ...(['entity', 'weak-entity', 'associative', 'view'].includes(kind) ? { physical: 'tabla', columns: COLUMNS } : {}) })), ...STATUSES.map((status) => ({ label: 'Texto', status, columns: COLUMNS }))],
    (entities) => ({ type: 'er', entities, relations: [] }),
  ),
  class: boxes(
    [...CLASS_KINDS.map((kind) => ({ kind, label: 'Texto', stereotype: 'algo', ...(kind === 'class' || kind === 'object' ? { attributes: ['+id: int'] } : {}) })), ...STATUSES.map((status) => ({ label: 'Texto', status, attributes: ['+id: int'], stereotype: 'entity' }))],
    (classes) => ({ type: 'class', classes, relations: [] }),
  ),
  state: boxes(
    [...STATE_KINDS.map((kind) => ({ kind, label: 'Texto' })), ...STATUSES.map((status) => ({ label: 'Texto', entry: 'algo', status })), { label: 'Grande', entry: 'algo', states: [{ label: 'Dentro' }] }],
    (states) => ({ type: 'state', states, transitions: [] }),
  ),
  shape: {
    bases: FREE_SHAPE_KINDS.filter((kind) => kind !== 'arrow').map((kind) => ({ kind, ...(kind === 'table' || kind === 'list' ? { rows: [['a', 'b'], ['c', 'd']] } : { text: 'Texto' }), ...(kind === 'icon' ? { icon: 'db' } : {}) })),
    looks: SHAPE_LOOKS,
    motions: SHAPE_MOTIONS,
    diagram: (shapes) => ({ type: 'architecture', nodes: [{ id: 'base', title: 'Base' }], edges: [], shapes }),
  },
};

const nameOf = (base: JsonObject): string => String(base.kind ?? base.variant ?? (base.status ? `status ${String(base.status)}` : (base.title ?? base.label)));

interface Placed {
  id: string;
  name: string;
  motion: string;
}

/** All the boxes of a type with one look: a column for each one, a few rows for its animations. */
function diagramOf({ bases, looks, motions, diagram }: Sheet, look: string): { doc: JsonObject; placed: Placed[] } {
  const placed = Object.keys(motions).flatMap((motion) => bases.map((base) => ({ base, motion })));
  const at = (i: number): { x: number; y: number } => ({ x: (i % CELL.columns) * CELL.width, y: Math.floor(i / CELL.columns) * CELL.height });
  const isFree = looks === SHAPE_LOOKS;
  const drawn = placed.map(({ base, motion }, i): JsonObject => {
    const inside = Array.isArray(base.states) ? { states: [{ id: `inside${i}`, label: 'Dentro' }] } : {};
    return { ...base, ...inside, ...looks[look], id: `n${i}`, motion, ...(isFree ? { ...at(i), y: at(i).y + CELL.height, width: 120, height: 70 } : {}) };
  });
  return {
    placed: placed.map(({ base, motion }, i) => ({ id: `n${i}`, name: nameOf(base), motion })),
    doc: {
      ...diagram(drawn),
      format: FORMAT_MAX,
      legend: false,
      motions: Object.fromEntries(Object.entries(motions).map(([name, frame]) => [name, { durationMs: 1000, frames: [{ at: 50, ...frame }] }])),
      ...(isFree ? {} : { positions: Object.fromEntries(placed.map((_, i) => [`n${i}`, at(i)])) }),
    },
  };
}

const STOP = `(async () => { for (const a of document.getAnimations()) { a.pause(); a.currentTime = 0; } await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))); })()`;

interface Shot {
  image: Rgba;
  frame: MotionBox;
  svg: string;
}

async function shotOf(page: Page, file: string): Promise<Shot> {
  const svg = await readFile(file, 'utf8');
  const [x = 0, y = 0, width = 0, height = 0] = (/viewBox="([^"]+)"/.exec(svg)?.[1] ?? '').split(' ').map(Number);
  await page.setViewportSize({ width: Math.ceil(width), height: Math.ceil(height) });
  await page.goto(pathToFileURL(file).href);
  await page.evaluate(STOP);
  return { image: decodePng(await page.screenshot()), frame: { x, y, width, height }, svg };
}

const { values } = parseArgs({ options: { engine: { type: 'string', default: 'chromium' }, theme: { type: 'string', default: THEMES.join() }, type: { type: 'string', default: Object.keys(SHEETS).join() }, look: { type: 'string' }, keep: { type: 'string' } } });
const engine = Object.entries(ENGINES).find(([name]) => name === values.engine)?.[1];
if (!engine) throw new Error(`--engine: ${Object.keys(ENGINES).join(', ')}`);
const themes = THEMES.filter((theme) => values.theme.split(',').includes(theme));
const work = values.keep ?? (await mkdtemp(join(tmpdir(), 'oak-check-still-')));
const browser = await engine.launch();
let bad = 0;
let seen = 0;
try {
  const page = await (await browser.newContext({ reducedMotion: 'no-preference' })).newPage();
  for (const type of values.type.split(',')) {
    const sheet = SHEETS[type];
    if (!sheet) throw new Error(`--type: ${Object.keys(SHEETS).join(', ')}`);
    for (const look of Object.keys(sheet.looks).filter((name) => !values.look || values.look.split(',').includes(name))) {
      const { doc, placed } = diagramOf(sheet, look);
      for (const theme of themes) {
        const name = `${type}-${look}-${theme}`;
        const { files } = await exportDiagram(doc, work, name, ['svg', 'svg-animated'], { theme });
        if (!files.svg || !files['svg-animated']) throw new Error(`${name} was not drawn`);
        const { svg, 'svg-animated': animated } = files;
        const still = await shotOf(page, svg);
        const boxesById = new Map([...still.svg.matchAll(/data-id="(n\d+)" data-x="([\d.-]+)" data-y="([\d.-]+)" data-w="([\d.]+)" data-h="([\d.]+)"/g)].map(([, id = '', ...box]) => [id, box.map(Number)]));
        const wrongIn = (moving: Shot): string[] => placed.flatMap(({ id, name: box, motion }) => {
          const [x = 0, y = 0, width = 0, height = 0] = boxesById.get(id) ?? [];
          if (width === 0) return [`${motion}: ${box} is not in the drawing`];
          const cut = ({ image, frame }: Shot): Rgba => cropOf(image, { x: x - frame.x - AROUND, y: y - frame.y - AROUND, width: width + 2 * AROUND, height: height + 2 * AROUND });
          const { share } = worstBlock(cut(still), cut(moving), TOLERANCE);
          return share > (COPIES.includes(motion) ? MAX_SHARE_COPY : MAX_SHARE) ? [`${motion}: ${box} ${Math.round(share * 100)} %`] : [];
        });
        // The browser may still paint a frame of before the pause in a page this big, more often under the filter of the print theme.
        let wrong = wrongIn(await shotOf(page, animated));
        for (let i = 1; i < LOOKS && wrong.length > 0; i++) wrong = wrongIn(await shotOf(page, animated));
        seen += placed.length;
        bad += wrong.length;
        if (wrong.length > 0) console.log(`${name}: ${wrong.join(', ')}`);
      }
    }
  }
} finally {
  await browser.close();
  if (!values.keep) await rm(work, { recursive: true, force: true });
}
console.log(`${seen} boxes, ${bad} that do not start as their still drawing`);
if (bad > 0) process.exitCode = 1;
