import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { boxesFromSvg, groupSelector } from 'oak-format/engine/render/boxes.js';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import { ROWS_SAMPLE, SAMPLES } from 'oak-format/engine/render/test-samples.js';

/**
 * The web editor's `readBoxes` (web/src/components/canvas/dom.ts) reads the live DOM, and the renderer cannot be
 * bundled into the web tests (it reaches node:fs), so the parity runs here, with the web package's jsdom as the DOM.
 */
interface DomElement {
  getAttribute(name: string): string | null;
}
interface Dom {
  window: { document: { querySelectorAll(selector: string): Iterable<DomElement> } };
}
const { JSDOM } = createRequire(new URL('../web/package.json', import.meta.url))('jsdom') as {
  JSDOM: new (html: string, options: { contentType: string }) => Dom;
};

type BoxMap = Record<string, { x: number; y: number; w: number; h: number }>;

function readBoxesFromDom(svg: string): { nodes: BoxMap; groups: BoxMap } {
  const { document } = new JSDOM(svg, { contentType: 'text/html' }).window;
  const read = (selector: string): BoxMap => {
    const out: BoxMap = {};
    for (const el of document.querySelectorAll(selector)) {
      const num = (key: string): number => Number(el.getAttribute(`data-${key}`));
      out[el.getAttribute('data-path') ?? el.getAttribute('data-id') ?? ''] = { x: num('x'), y: num('y'), w: num('w'), h: num('h') };
    }
    return out;
  };
  return { nodes: read(groupSelector('oak-node')), groups: read(`${groupSelector('oak-zone')}, ${groupSelector('oak-lane')}`) };
}

describe('boxesFromSvg and a reading of the DOM', () => {
  it.each(Object.entries({ ...SAMPLES, 'box with rows': ROWS_SAMPLE }))('agree on the %s sample', async (_type, sample) => {
    const { svg } = await renderDiagram(parseDiagram(sample), { editor: true });
    const boxes = boxesFromSvg(svg);
    expect(Object.keys(boxes.nodes).length).toBeGreaterThan(0);
    expect(boxes).toEqual(readBoxesFromDom(svg));
  });
});
