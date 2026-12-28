import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { closeBrowser, htmlToPng, urlToPng, type UrlPngOptions } from '../src/browser.js';
import { diagramPageHtml } from 'oak-format/engine/page.js';
import { exportDiagram } from '../src/api.js';
import { startLive } from '../src/live.js';
import { mapRepo } from '../src/map.js';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import { readSource } from '../src/read-source.js';
import { toOak } from 'oak-format/engine/dsl/index.js';
import { exampleFile } from './browser-lab.js';

interface Picture {
  name: string;
  source: string;
  /** What to photograph; the whole sheet without it. */
  selector?: string;
}

/** One diagram in several looks: examples/look-<name>.oak → docs/examples/look-<name>.png. */
const LOOKS = ['default', 'blueprint', 'candy', 'midnight', 'forest', 'terra'] as const;

/** Every picture shown in the README gallery: source file in the examples → docs/examples/<name>.png. */
const GALLERY: readonly Picture[] = [
  { name: 'flow', source: 'flow.json' },
  { name: 'aws', source: 'aws.json' },
  { name: 'arch', source: 'arch.json' },
  { name: 'gantt', source: 'gantt.json' },
  { name: 'sequence', source: 'sequence.json' },
  { name: 'er', source: 'er.json' },
  { name: 'class', source: 'class.json' },
  { name: 'state', source: 'state.json' },
  { name: 'mindmap', source: 'mindmap.json' },
  { name: 'gitgraph', source: 'gitgraph.json' },
  { name: 'chart', source: 'chart.json' },
  { name: 'wireframe', source: 'wireframe.json' },
  { name: 'imported', source: 'imported.mmd' },
  { name: 'shapes', source: 'shapes.json' },
  { name: 'how-it-works', source: 'how-it-works.oak' },
  { name: 'order-in-motion', source: 'order-in-motion.oak' },
  { name: 'styles', source: 'styles.oak' },
  { name: 'sankey', source: 'sankey.oak', selector: '.oak-sheet svg' },
  { name: 'topic', source: 'topic.oak', selector: '.oak-sheet svg' },
  { name: 'incident-response', source: 'format4-incident-response.oak' },
  { name: 'code-map', source: 'code-map.json' },
  ...LOOKS.map((look) => ({ name: `look-${look}`, source: `look-${look}.oak`, selector: '.oak-sheet svg' })),
];

const PANEL = { port: 4811, open: 'er.oak', asOak: 'er.json', also: ['flow.json', 'sequence.json', 'class.json', 'state.json', 'mindmap.json'] };
const COMMUNITY = 'https://editor.openarchkit.dev/#/p';
const ENGLISH = { 'oak-lang': 'en' };
const LIGHT = { 'prefers-color-scheme': 'light', 'prefers-reduced-motion': 'no-preference' };
const SCALE = 1.5;
const EXAMPLES = resolve('examples');
const OUT = resolve('docs', 'examples');

const only = new Set(process.argv.slice(2));
const wanted = (name: string): boolean => only.size === 0 || only.has(name);

/** The panel on a scratch folder, so no local file or path shows up. */
async function photographPanel(name: string, open: string, shot: UrlPngOptions, fill: (dir: string) => void): Promise<void> {
  const dir = resolve('out', `readme-${name}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  fill(dir);
  const live = await startLive({ dir, port: PANEL.port, host: '127.0.0.1' });
  try {
    const url = `${live.url}#${encodeURIComponent(open)}`;
    await urlToPng(url, join(OUT, `${name}.png`), { scale: 1, waitFor: 'iframe', settleMs: 2500, cookies: ENGLISH, hide: ['span[dir="rtl"][title]'], ...shot });
    console.log(`panel (${open}) → docs/examples/${name}.png`);
  } finally {
    await live.close();
  }
}

mkdirSync(OUT, { recursive: true });
try {
  if (wanted('code-map')) {
    const res = await mapRepo('.', { outPath: join(EXAMPLES, 'code-map.json'), lang: 'en', depth: 'packages' });
    console.log(`discover . → examples/code-map.json\n${res.summary}`);
  }
  for (const { name, source, selector = '.oak-sheet' } of GALLERY) {
    if (!wanted(name)) continue;
    const src = readSource(exampleFile(source));
    const spec = { ...src.check(parseDiagram), lang: 'en' as const };
    const rendered = await renderDiagram(spec);
    const out = join(OUT, `${name}.png`);
    await htmlToPng(diagramPageHtml(spec, rendered), out, { selector, scale: SCALE });
    console.log(`${source} → docs/examples/${name}.png`);
  }
  if (wanted('effects')) {
    const { data } = readSource(join(EXAMPLES, 'effects.oak'));
    const { files } = await exportDiagram({ ...parseDiagram(data), lang: 'en' }, resolve('out'), 'effects', ['svg-animated']);
    if (files['svg-animated']) copyFileSync(files['svg-animated'], join(OUT, 'effects.svg'));
    console.log('effects.oak → docs/examples/effects.svg');
  }
  if (wanted('community')) {
    await urlToPng(COMMUNITY, join(OUT, 'community.png'), { width: 1360, height: 845, scale: 1, waitFor: 'article, li', settleMs: 6000, cookies: ENGLISH, media: LIGHT });
    console.log('community (online) → docs/examples/community.png');
  }
  if (wanted('panel')) {
    await photographPanel('panel', PANEL.open, { width: 1600, height: 900, press: ['Alt', 'c'] }, (dir) => {
      writeFileSync(join(dir, PANEL.open), toOak(readSource(exampleFile(PANEL.asOak)).data));
      for (const file of PANEL.also) copyFileSync(exampleFile(file), join(dir, file));
    });
  }
  if (wanted('library')) {
    await photographPanel('library', 'orders.oak', { width: 1280, height: 720, media: LIGHT, click: ['button[aria-label="Library"]', '[role="tab"]:last-of-type'] }, (dir) => {
      copyFileSync(join(EXAMPLES, 'look-midnight.oak'), join(dir, 'orders.oak'));
    });
  }
} finally {
  await closeBrowser();
}
