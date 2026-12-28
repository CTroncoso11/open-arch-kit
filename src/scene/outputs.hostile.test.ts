import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { exportPages } from '../api.js';
import { convertTo } from '../convert-to.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { MOTION_PRESETS } from 'oak-format/engine/motion/types.js';
import { canRead } from 'oak-format/engine/read-diagram.js';
import { FORMATS, dir, expectHarmless, filesOf, newName, readFileOf, type Path } from '../test-utils/hostile-files.js';
import { HOSTILE_TEXTS, ICON, MARK, NOT_A_NUMBER, NOT_A_TEXT, ODD_TEXTS, PROTOTYPE_NAMES, PULSE, everything, placesIn, randomFrom, refusals, withValue } from 'oak-format/engine/test-utils/hostile.js';
import { readMarkup, seenText } from '../test-utils/markup.js';
import { drawPacket } from 'oak-format/engine/scene/packet.js';

/* Every file that a scene is exported to, with hostile things in it. */

const LABELS: readonly Path[] = [['title'], ['nodes', 0, 'label'], ['edges', 0, 'label'], ['shapes', 0, 'text'], ['packets', 'pedido', 'label'], ['animate', 'steps', 0, 'label'], ['animate', 'steps', 1, 'label']];
const labelled = (text: string): JsonObject => LABELS.reduce((file, path) => withValue(file, path, text), everything());

it('exports the file that has everything', async () => {
  for (const [format, text] of Object.entries(await filesOf(everything()))) expectHarmless(format, text, 'everything');
});

describe('a text of the person', () => {
  /** What the drawing is made of when the texts are good ones: short, long and in two lines. */
  const usual = (async () => {
    const out = new Map<string, { elements: Set<string>; scripts: number }>();
    for (const text of [MARK, `${MARK} `.repeat(12), `${MARK}\n${MARK}`]) {
      for (const preset of MOTION_PRESETS) {
        for (const [format, file] of Object.entries(await filesOf(labelled(text), FORMATS, preset))) {
          const { elements, scripts } = readFileOf(format, file);
          out.set(format, { elements: new Set([...(out.get(format)?.elements ?? []), ...elements]), scripts: scripts.length });
        }
      }
    }
    return out;
  })();

  it.each([...HOSTILE_TEXTS, ...ODD_TEXTS])('%j is only text in every file', async (text) => {
    const file = labelled(text);
    expect(refusals(file)).toEqual([]);
    for (const preset of MOTION_PRESETS) {
      for (const [format, out] of Object.entries(await filesOf(file, FORMATS, preset))) {
        const read = expectHarmless(format, out, `${JSON.stringify(text)} ${preset}`);
        const known = (await usual).get(format);
        expect([...read.elements].filter((element) => !known?.elements.has(element)), `${format} ${preset}`).toEqual([]);
        expect(read.scripts.length, `${format} ${preset}`).toBe(known?.scripts);
        if (HOSTILE_TEXTS.some((hostile) => hostile === text)) expect(seenText(read), `${format} ${preset}`).toContain(text.replace(/\s+/g, ''));
      }
    }
  });

  it.each([...HOSTILE_TEXTS, ...ODD_TEXTS])('%j is only text in a file with pages', async (text) => {
    const { type: _type, format: _format, ...rest } = labelled(text);
    const page = (id: string): JsonObject => ({ id, name: text, diagram: { type: 'flow', ...rest } });
    const { files, pages } = await exportPages({ type: 'pages', format: 2, title: text, pages: [page('p'), page('constructor')] }, dir, dir, newName(), ['svg-animated', 'html']);
    expectHarmless('html', await readFile(files.html ?? '', 'utf8'), 'pages');
    for (const one of pages) expectHarmless('svg-animated', await readFile(one.files['svg-animated'] ?? '', 'utf8'), one.id);
  });

  it('is only text in the other languages of diagrams', () => {
    for (const text of HOSTILE_TEXTS) {
      const { text: mermaid } = convertTo(labelled(text), 'mermaid', (work) => work(labelled(text)));
      const lines = mermaid.split('\n').filter((line) => line.includes(MARK));
      expect(lines.length, text).toBeGreaterThan(0);
      for (const line of lines) expect(line, text).toMatch(/^(?:title: .*|\s+\w+\["[^"]*"\]|\s+\w+ -->\|"[^"]*"\| \w+)$/);
    }
  });

  it('is shown once by each packet, whatever it is made of', async () => {
    for (const text of HOSTILE_TEXTS.filter((hostile) => !hostile.includes('\n'))) {
      const file = withValue(everything(), ['packets', 'pedido', 'label'], text);
      const [good, bad] = await Promise.all([filesOf(everything(), ['svg-animated']), filesOf(file, ['svg-animated'])]);
      const times = (whole: string | undefined, part: string): number => seenText(readMarkup(whole ?? '')).split(part.replace(/\s+/g, '')).length - 1;
      expect(times(bad['svg-animated'], text), text).toBeGreaterThan(0);
      expect(times(bad['svg-animated'], text), text).toBe(times(good['svg-animated'], 'Pedido'));
    }
  });
});

describe('a piece with a name that every object has', () => {
  it.each(PROTOTYPE_NAMES)('%s moves as any other', async (name) => {
    const file = JSON.parse(JSON.stringify(everything()).replaceAll('"b"', JSON.stringify(name))) as JsonObject;
    expect(refusals(file)).toEqual([]);
    for (const preset of MOTION_PRESETS) {
      const [plain, odd] = await Promise.all([filesOf(everything(), ['svg-animated'], preset), filesOf(file, ['svg-animated'], preset)]);
      const { elements } = expectHarmless('svg-animated', odd['svg-animated'] ?? '', `${name} ${preset}`);
      expect([...elements].sort(), preset).toEqual([...readMarkup(plain['svg-animated'] ?? '').elements].sort());
    }
  });
});

describe('a file changed at random', () => {
  const inScene = (path: Path): boolean => ['motions', 'packets', 'icons', 'styles', 'colors', 'animate'].includes(String(path[0]));
  const PLACES = placesIn(everything()).filter(inScene);
  const VALUES: readonly unknown[] = [...HOSTILE_TEXTS, ...NOT_A_TEXT, ...NOT_A_NUMBER, ...PROTOTYPE_NAMES, 0, 0.5, 1, 3, 100, 60_000, 'a', 'c', 's', 'latido', 'pedido', 'caja', 'marca', 'back', 'out', 'draw', 'grow', 'diamond', 'none', '#112233', ['a', 'b', 'c'], [4, 2], { from: 'c', to: 'b' }, PULSE, ICON, [{ do: 'show', on: ['a'], with: 'grow' }]];

  it('is drawn whenever it can be read', async () => {
    const random = randomFrom(20_262);
    let drawn = 0;
    for (let n = 0; n < 1500; n++) {
      let file = everything();
      for (let times = 1 + random(2); times > 0; times--) file = withValue(file, PLACES[random(PLACES.length)] ?? [], VALUES[random(VALUES.length)]);
      const data = JSON.parse(JSON.stringify(file)) as JsonObject;
      if (!canRead(data) || drawn >= 250) continue;
      drawn++;
      const what = JSON.stringify(data);
      for (const [format, out] of Object.entries(await filesOf(data, ['svg', 'svg-animated']))) expectHarmless(format, out, what);
    }
    expect(drawn).toBeGreaterThan(80);
  });
});

describe('the packet of the editor', () => {
  it('show a packet with any text', () => {
    for (const label of [...HOSTILE_TEXTS, ...ODD_TEXTS]) {
      const read = readMarkup(drawPacket({ label, color: '#112233', trail: true }).whole);
      expect(read.problem, label).toBeUndefined();
      expect([...read.elements], label).toEqual([...readMarkup(drawPacket({ label: 'Pedido', color: '#112233', trail: true }).whole).elements]);
    }
  });

  it('leave out an icon that is not one', () => {
    for (const icon of ['own:constructor', 'own:nada', '__proto__', ...HOSTILE_TEXTS]) expect(readMarkup(drawPacket({ icon }, { caja: ICON }).whole).problem, icon).toBeUndefined();
  });
});
