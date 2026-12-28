import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { closeBrowser, htmlToPng, urlToPng } from '../src/browser.js';
import { diagramPageHtml } from 'oak-format/engine/page.js';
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
];

/** The panel opens a scratch folder with only these examples, so no local file or path shows up. */
const PANEL = { port: 4811, open: 'er.oak', asOak: 'er.json', also: ['flow.json', 'sequence.json', 'class.json', 'state.json', 'mindmap.json'] };
const SCALE = 1.5;
const EXAMPLES = resolve('examples');
const OUT = resolve('docs', 'examples');

const only = new Set(process.argv.slice(2));
const wanted = (name: string): boolean => only.size === 0 || only.has(name);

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
  if (wanted('panel')) {
    const dir = resolve('out', 'readme-panel');
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, PANEL.open), toOak(readSource(exampleFile(PANEL.asOak)).data));
    for (const file of PANEL.also) copyFileSync(exampleFile(file), join(dir, file));
    const live = await startLive({ dir, port: PANEL.port, host: '127.0.0.1' });
    try {
      const url = `${live.url}#${encodeURIComponent(PANEL.open)}`;
      const shot = { width: 1600, height: 900, scale: 1, waitFor: 'iframe', settleMs: 2500, cookies: { 'oak-lang': 'en' }, press: ['Alt', 'c'] as const, hide: ['span[dir="rtl"][title]'] };
      await urlToPng(url, join(OUT, 'panel.png'), shot);
      console.log(`panel (${PANEL.open}) → docs/examples/panel.png`);
    } finally {
      await live.close();
    }
  }
} finally {
  await closeBrowser();
}
