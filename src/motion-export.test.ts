import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { exportDiagram, exportPages } from './api.js';
import { lookOf } from './cli-options.js';
import { MOTION_PRESETS } from 'oak-format/engine/motion/index.js';

const SPEC = {
  type: 'flow',
  nodes: [
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
    { id: 'c', label: 'C' },
  ],
  edges: [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c' },
  ],
};

const MOVING = { ...SPEC, edges: [{ from: 'a', to: 'b', motion: 'dot', speed: 'slow' }, { from: 'b', to: 'c' }] };

const dirs: string[] = [];
const scratch = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'oak-motion-'));
  dirs.push(dir);
  return dir;
};
async function animated(spec: object, motion?: (typeof MOTION_PRESETS)[number]): Promise<string> {
  const res = await exportDiagram(spec, scratch(), 'd', ['svg-animated'], motion ? { motion } : {});
  return readFileSync(res.files['svg-animated'] ?? '', 'utf8');
}

afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

describe('svg-animated with a motion preset', () => {
  it.each(MOTION_PRESETS)('%s: march paths, keyframes and hover rules', async (preset) => {
    const svg = await animated(SPEC, preset);
    expect(svg).toContain('class="oak-march"');
    expect(svg).toContain('@keyframes oak-march');
    expect(svg).toContain(':has(');
    expect(svg).not.toMatch(/^<svg[^>]*class="[^"]*oak-animated/);
  });

  it('takes the preset from the animate block when no option is given', async () => {
    const svg = await animated({ ...SPEC, animate: { preset: 'walkthrough' } });
    expect(svg).toContain('class="oak-cam"');
  });

  it('the option wins over the animate block', async () => {
    const svg = await animated({ ...SPEC, animate: { preset: 'walkthrough' } }, 'pulse');
    expect(svg).not.toContain('class="oak-cam"');
    expect(svg).toMatch(/<svg[^>]*class="[^"]*oak-pulse/);
  });

  it('without a preset keeps the dash loop and only adds hover focus', async () => {
    const svg = await animated(SPEC);
    expect(svg).toMatch(/^<svg[^>]*class="oak-animated"/);
    expect(svg).toContain('@keyframes oak-flow');
    expect(svg).toContain(':has(');
    expect(svg).not.toContain('class="oakm-');
  });
});

describe('motion option validation', () => {
  it.each(MOTION_PRESETS)('accepts %s', (preset) => {
    expect(lookOf({ motion: preset }).motion).toBe(preset);
  });

  it('accepts no motion', () => {
    expect(lookOf({}).motion).toBeUndefined();
  });

  it('rejects an unknown preset', () => {
    expect(() => lookOf({ motion: 'wobble' })).toThrow();
  });
});

describe('an arrow with its own motion in the files', () => {
  it('moves in the HTML page and in a file with pages; the static SVG has no trace', async () => {
    const res = await exportDiagram(MOVING, scratch(), 'd', ['html', 'svg']);
    const pages = { type: 'pages', pages: [{ id: 'uno', name: 'Uno', diagram: MOVING }, { id: 'dos', name: 'Dos', diagram: SPEC }] };
    const book = await exportPages(pages, scratch(), scratch(), 'p', ['html']);
    for (const file of [res.files.html, book.files.html]) {
      const html = readFileSync(file ?? '', 'utf8');
      expect(html.match(/class="oak-mv"/g)).toHaveLength(1);
      expect(html).toContain('@keyframes oak-mv-dot');
    }
    expect(readFileSync(res.files.svg ?? '', 'utf8')).not.toMatch(/oak-mv/);
  });

  it('keeps the dash loop of the others in the animated SVG without a preset', async () => {
    const svg = await animated(MOVING);
    expect(svg).toMatch(/^<svg[^>]*class="oak-animated"/);
    expect(svg.match(/class="oak-mv"/g)).toHaveLength(1);
  });

  it('leaves the page of a drawing without it as it was', async () => {
    const res = await exportDiagram(SPEC, scratch(), 'd', ['html']);
    expect(readFileSync(res.files.html ?? '', 'utf8')).not.toMatch(/oak-mv|class="oak-march"/);
  });
});
