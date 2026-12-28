import type { Page } from 'puppeteer-core';
import { afterAll, describe, expect, it } from 'vitest';
import { closeBrowser, withStage } from '../../browser.js';
import { diagramPageHtml, pagesHtml, type SheetPage } from 'oak-format/engine/page.js';
import { readDiagram } from 'oak-format/engine/read-diagram.js';
import { renderDiagram } from 'oak-format/engine/render/index.js';
import { standaloneSvg } from 'oak-format/engine/standalone-svg.js';
import { withPageIds } from 'oak-format/engine/svg.js';
import { CLEANED_SVGS, HIT, HOSTILE_SVGS } from 'oak-format/engine/test-utils/hostile-svgs.js';
import { ICON_BYTES_MAX } from 'oak-format/engine/model/limits.js';
import { iconBytes } from 'oak-format/engine/model/icons/own.js';
import { drawnIconName } from 'oak-format/engine/model/icons/own-svg.js';

/* The same list as own-svg.test.ts, in a real browser: it is who decides what runs. */

const PER_DRAWING = 12;
const ALLOWED = ['svg', 'g', 'defs', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'linearGradient', 'radialGradient', 'stop', 'symbol'];

/** Drawings of boxes, each box with one icon of the list. */
async function drawings(svgs: readonly string[]): Promise<{ html: string; svg: string; ids: string[] }[]> {
  const groups = Array.from({ length: Math.ceil(svgs.length / PER_DRAWING) }, (_, i) => svgs.slice(i * PER_DRAWING, (i + 1) * PER_DRAWING));
  return Promise.all(
    groups.map(async (group) => {
      const icons = Object.fromEntries(group.map((svg, i) => [`i${i}`, svg]));
      const nodes = Object.keys(icons).map((name) => ({ id: name, title: name, icon: `own:${name}` }));
      const { spec } = readDiagram({ type: 'architecture', format: 2, icons, nodes, edges: [] });
      const rendered = await renderDiagram(spec);
      const ids = Object.keys(icons).flatMap((name) => drawnIconName(`own:${name}`, icons)?.slice('own:'.length) ?? []);
      return { html: diagramPageHtml(spec, rendered), svg: standaloneSvg(rendered.svg, {}), ids };
    }),
  );
}

interface Seen {
  hits: number;
  outside: string[];
  dialogs: number;
}

/** Opens the page and does what a person can do in it, and says what it tried to run or to load. */
async function visit(html: string, look: (page: Page) => Promise<void> = async () => undefined): Promise<Seen> {
  return withStage(html, async (page, url) => {
    const seen: Seen = { hits: 0, outside: [], dialogs: 0 };
    await page.setRequestInterception(true);
    page.on('request', (request) => {
      const isOutside = !/^(?:file|data|blob|about):/.test(request.url()) && !request.url().includes('fonts.g');
      if (isOutside) seen.outside.push(request.url());
      void (isOutside ? request.abort() : request.continue());
    });
    page.on('dialog', (dialog) => {
      seen.dialogs++;
      void dialog.dismiss();
    });
    await page.goto(url, { waitUntil: 'load' });
    await look(page);
    await page.evaluate(async () => {
      for (const element of document.querySelectorAll('svg, svg *')) {
        for (const type of ['mouseover', 'pointerdown', 'click', 'focus', 'load', 'error']) element.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }));
      }
      await new Promise((done) => setTimeout(done, 150));
    });
    seen.hits = await page.evaluate(() => Number(Reflect.get(globalThis, 'oakHit') ?? 0));
    expect(page.url()).toBe(url);
    return seen;
  });
}

const NOTHING: Seen = { hits: 0, outside: [], dialogs: 0 };

describe('hostile icons in Chrome', () => {
  afterAll(closeBrowser);

  it('would run and load things if they were not cleaned', async () => {
    const names = ['onload in the root', 'an img of html', 'html inside', 'an image from outside', 'handlers of the mouse'];
    const raw = names.map((name) => CLEANED_SVGS[name] ?? '').join('');
    const seen = await visit(`<!doctype html><body>${raw}</body>`);
    expect(seen.hits).toBeGreaterThanOrEqual(4);
    expect(seen.outside.join(' ')).toContain('evil.invalid/a.png');
  });

  it('run nothing, load nothing and leave only figures, in a page and in an .svg', async () => {
    const small = Object.values(HOSTILE_SVGS).filter((svg) => iconBytes(svg) <= ICON_BYTES_MAX);
    const all = await drawings(small);
    const ids = all.flatMap((drawing) => drawing.ids);
    expect(ids).toHaveLength(Object.keys(CLEANED_SVGS).length);

    for (const { html, svg, ids: inThis } of all) {
      const seen = await visit(html, async (page) => {
        const found = await page.evaluate(
          async (text, allowed) => {
            const symbols = [...document.querySelectorAll('symbol[id^="oi-"]')];
            const strangers = (roots: Element[]): string[] => roots.flatMap((root) => [root, ...root.querySelectorAll('*')]).flatMap((el) => (allowed.includes(el.localName) && el.namespaceURI === 'http://www.w3.org/2000/svg' ? [] : [el.outerHTML.slice(0, 200)]));
            const file = new DOMParser().parseFromString(text, 'image/svg+xml');
            const image = new Image();
            const loads = new Promise<boolean>((done) => {
              image.onload = () => done(true);
              image.onerror = () => done(false);
            });
            image.src = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
            document.body.append(image, document.importNode(file.documentElement, true));
            const inFile = [...file.querySelectorAll('symbol[id^="oi-"]')];
            return { ids: symbols.map((el) => el.id), strangers: [...strangers(symbols), ...strangers(inFile)], inFile: inFile.length, wellWritten: file.querySelector('parsererror') === null, loads: await loads };
          },
          svg,
          ALLOWED,
        );
        expect(found).toEqual({ ids: [...new Set(inThis)], strangers: [], inFile: new Set(inThis).size, wellWritten: true, loads: true });
      });
      expect(seen).toEqual(NOTHING);
    }
  });

  it('are drawn in a moment, also the ones that would stop the page', async () => {
    const heavy = Object.entries(CLEANED_SVGS).flatMap(([name, svg]) => (/dashes|bigger|without an end/.test(name) ? [svg] : []));
    expect(heavy.length).toBeGreaterThan(6);
    const [drawing] = await drawings(heavy);
    await withStage(drawing?.html ?? '', async (page, url) => {
      await page.goto(url);
      const start = performance.now();
      await page.screenshot({ type: 'png' });
      expect(performance.now() - start).toBeLessThan(10_000);
    });
  });

  it('draws a good icon with its colours, and one without them with those of its box', async () => {
    const icons = {
      gradient: '<svg viewBox="0 0 8 8"><defs><linearGradient id="a"><stop offset="0" stop-color="red"/><stop offset="1" stop-color="red"/></linearGradient></defs><path d="M0 0h8v8H0z" fill="url(#a)"/></svg>',
      plain: '<svg viewBox="0 0 8 8"><path d="M0 0h8v8H0z"/></svg>',
    };
    const nodes = Object.keys(icons).map((name) => ({ id: name, title: name, icon: `own:${name}` }));
    const { spec } = readDiagram({ type: 'architecture', format: 2, icons, nodes, edges: [] });
    const html = diagramPageHtml(spec, await renderDiagram(spec));
    const colors = await withStage(html, async (page, url) => {
      await page.goto(url);
      const boxes = await page.$$eval('use[href^="#oi-"]', (uses) => uses.map((use) => [use.getBoundingClientRect(), getComputedStyle(use).color] as const).map(([{ x, y, width, height }, color]) => ({ x: x + width / 2, y: y + height / 2, color })));
      const shot = await page.screenshot({ type: 'png', encoding: 'base64' });
      return page.evaluate(
        async (png, points) => {
          const image = new Image();
          image.src = `data:image/png;base64,${png}`;
          await image.decode();
          const canvas = new OffscreenCanvas(image.width, image.height);
          const pen = canvas.getContext('2d');
          pen?.drawImage(image, 0, 0);
          return points.map(({ x, y, color }) => ({ seen: `rgb(${[...(pen?.getImageData(Math.round(x), Math.round(y), 1, 1).data ?? [])].slice(0, 3).join(', ')})`, color }));
        },
        shot,
        boxes,
      );
    });
    expect(colors[0]?.seen).toBe('rgb(255, 0, 0)');
    expect(colors[1]?.seen).toBe(colors[1]?.color);
  });
});

describe('the icons of two pages of one document', () => {
  afterAll(closeBrowser);

  it('are seen in the second page too, when each page has its own ids', async () => {
    const red = '<svg viewBox="0 0 8 8"><linearGradient id="a"><stop stop-color="red"/></linearGradient><path d="M0 0h8v8H0z" fill="url(#a)"/></svg>';
    const { spec } = readDiagram({ type: 'architecture', format: 2, icons: { red }, nodes: [{ id: 'a', title: 'A', icon: 'own:red' }], edges: [] });
    const rendered = await renderDiagram(spec);
    const page = (n: number): SheetPage => ({ id: `p${n}`, name: `P${n}`, spec, rendered: { ...rendered, svg: withPageIds(rendered.svg, n) } });
    const isRed = await withStage(pagesHtml('x', [page(0), page(1)]), async (view, url) => {
      await view.goto(`${url}#p1`);
      const use = await view.$('#p1 use[href^="#oi-"]');
      const shot = await use?.screenshot({ type: 'png', encoding: 'base64' });
      return view.evaluate(async (png) => {
        const image = new Image();
        image.src = `data:image/png;base64,${png}`;
        await image.decode();
        const pen = new OffscreenCanvas(image.width, image.height).getContext('2d');
        pen?.drawImage(image, 0, 0);
        return [...(pen?.getImageData(image.width / 2, image.height / 2, 1, 1).data ?? [])];
      }, shot ?? '');
    });
    expect(isRed).toEqual([255, 0, 0, 255]);
  });
});

it('the trap of the list is code that a browser understands', () => {
  expect(() => new Function(HIT)).not.toThrow();
});
