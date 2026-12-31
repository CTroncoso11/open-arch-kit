import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from 'puppeteer-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { exportDiagram, exportPages } from '../../api.js';
import { readSource } from '../../read-source.js';
import { parseOak } from 'oak-format/engine/dsl/index.js';
import { closeBrowser, withStage } from '../../browser.js';
import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import { ENGINE_EXAMPLES } from '../../test-utils/engine-package.js';

let dir = '';
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'oak-page-player-'));
});
afterAll(async () => {
  rmSync(dir, { recursive: true, force: true });
  await closeBrowser();
});

async function htmlOf(input: unknown, name: string): Promise<string> {
  const { files } = await exportDiagram(input, dir, name, ['html']);
  return readFileSync(files.html ?? '', 'utf8');
}
const example = (name: string): Promise<string> => htmlOf(readSource(join(ENGINE_EXAMPLES, `${name}.oak`)).data, name);

/** `firstMs`: what the tap on `a` lasts. */
const tapped = (firstMs: number): JsonObject => ({
  type: 'architecture',
  format: 3,
  packets: { p: { label: 'Hola' } },
  nodes: [{ id: 'a', title: 'Ana <b>' }, { id: 'b', title: 'Bea' }],
  edges: [{ from: 'a', to: 'b' }],
  taps: [
    { on: 'a', hint: 'hand', actions: [{ do: 'write', on: 'b', part: 'title', text: 'Uno', overMs: firstMs }] },
    { on: 'b', actions: [{ do: 'write', on: 'a', part: 'title', text: 'Dos', overMs: 400 }] },
  ],
});
const TAPPED = tapped(400);

async function on<A>(html: string, work: (page: Page) => Promise<A>, prepare: (page: Page) => Promise<void> = async () => undefined): Promise<A> {
  return withStage(html, async (page, url) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await prepare(page);
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForSelector('.oak-play-status, .oak-play input');
    const out = await work(page);
    expect(errors).toEqual([]);
    return out;
  });
}
const status = (page: Page): Promise<string> => page.$eval('.oak-play-status', (el) => el.textContent ?? '');
const until = (page: Page, text: string): Promise<unknown> => page.waitForFunction((wanted) => document.querySelector('.oak-play-status')?.textContent?.includes(wanted), { timeout: 20_000 }, text);
/** Counts the rounds: each one brings a new drawing. */
const countRounds = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const sheet = document.querySelector('.oak-sheet');
    document.body.dataset.rounds = '0';
    new MutationObserver((records) => {
      const added = records.flatMap((record) => [...record.addedNodes]).filter((node) => node.nodeName === 'svg').length;
      document.body.dataset.rounds = String(Number(document.body.dataset.rounds) + added);
    }).observe(sheet ?? document.body, { childList: true });
  });
const rounds = (page: Page): Promise<string | undefined> => page.evaluate(() => document.body.dataset.rounds);
const later = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

describe('a page with something to touch', () => {
  it('keeps the focus in the controls when the button to go back to the start goes away', async () => {
    await on(await htmlOf(TAPPED, 'reset'), async (page) => {
      await page.click('[data-oak-tap]');
      const reset = await page.waitForSelector('.oak-play button ::-p-text(Volver al comienzo)', { visible: true });
      await reset?.click();
      expect(await page.evaluate(() => document.activeElement?.closest('.oak-play') !== null)).toBe(true);
    });
  });

  it('makes buttons with a name, that answer to a click, a finger, Enter and Space, once each', async () => {
    await on(await htmlOf(TAPPED, 'tapped'), async (page) => {
      const buttons = await page.$$eval('[data-oak-tap]', (list) => list.map((el) => [el.getAttribute('role'), el.getAttribute('tabindex'), el.getAttribute('aria-label'), el.querySelector('.oak-tap-hand') !== null, el.querySelector('.oak-tap-ring') !== null]));
      expect(buttons).toEqual([
        ['button', '0', 'Ana <b>: tócalo para ver qué pasa', true, false],
        ['button', '0', 'Bea: tócalo para ver qué pasa', false, true],
      ]);
      await countRounds(page);
      await page.click('[data-oak-tap="a"]');
      await later(1200);
      expect(await rounds(page)).toBe('1');
      await page.touchscreen.tap(...(await page.$eval('[data-oak-tap="b"]', (el): [number, number] => { const box = el.getBoundingClientRect(); return [box.x + box.width / 2, box.y + box.height / 2]; })));
      await later(1200);
      expect(await rounds(page)).toBe('2');
      await page.$eval('[data-oak-tap="a"]', (el) => el instanceof SVGElement && el.focus());
      await page.keyboard.press('Enter');
      await later(1200);
      expect(await page.evaluate(() => document.activeElement?.getAttribute('data-oak-tap'))).toBe('a');
      await page.keyboard.press('Space');
      await later(1200);
      expect(await rounds(page)).toBe('4');
      expect(await page.evaluate(() => scrollY)).toBe(0);
    });
  });

  it('keeps a tap that comes while something plays, and runs it once', async () => {
    await on(await htmlOf(tapped(3000), 'waiting'), async (page) => {
      await countRounds(page);
      await page.click('[data-oak-tap="a"]');
      await page.click('[data-oak-tap="b"]');
      await page.click('[data-oak-tap="b"]');
      expect(await rounds(page)).toBe('1');
      expect(await status(page)).toContain('empieza cuando termine');
      await page.waitForFunction(() => document.body.dataset.rounds === '2', { timeout: 20_000 });
      await later(1500);
      expect(await rounds(page)).toBe('2');
      const texts = await page.$$eval('.oak-sheet > svg text', (list) => list.map((el) => el.textContent));
      expect(texts).toEqual(expect.arrayContaining(['Uno', 'Dos']));
    });
  });

  it('pauses what plays and leaves what waits waiting', async () => {
    await on(await htmlOf(tapped(1200), 'paused'), async (page) => {
      await countRounds(page);
      await page.click('[data-oak-tap="a"]');
      await page.click('[data-oak-tap="b"]');
      const toggle = (name: string): Promise<void> => page.evaluate((wanted) => [...document.querySelectorAll<HTMLButtonElement>('.oak-play button')].find((button) => (button.getAttribute('aria-label') ?? button.textContent ?? '').includes(wanted))?.click(), name);
      await toggle('Pausar');
      await later(1800);
      expect(await rounds(page)).toBe('1');
      expect(await status(page)).toContain('empieza cuando termine');
      await toggle('Reproducir');
      await page.waitForFunction(() => document.body.dataset.rounds === '2', { timeout: 20_000 });
      await later(1000);
      expect(await rounds(page)).toBe('2');
    });
  });

  it('plays the changes of a table that has a private column of numbers', async () => {
    const input = parseOak('architecture right format 3\ndataset d\n  columns id number, producto text, tarjeta number\n  row 1, Polera, 4111\napi "API"\nbase "Base" [table: d, show: [id, producto]]\napi -> base\non tap api\n  insert d 3, Gorro, 4333\n  update d 1 [producto: Jeans, tarjeta: 4999]').data;
    const html = await htmlOf(input, 'private-number');
    expect(html).not.toMatch(/\b(?:4111|4333|4999)\b/);
    await on(html, async (page) => {
      await page.click('[data-oak-tap="api"]');
      await page.waitForFunction(() => ['Gorro', 'Jeans'].every((text) => document.querySelector('.oak-sheet > svg')?.textContent?.includes(text)), { timeout: 10_000 });
    });
  });

  it('with less motion the hints do not move and the round ends at once', async () => {
    await on(
      await htmlOf(TAPPED, 'calm'),
      async (page) => {
        const moving = (): Promise<number> => page.evaluate(() => document.getAnimations().filter((one) => one.playState === 'running').length);
        expect(await page.$('.oak-tap-ring')).not.toBeNull();
        expect(await moving()).toBe(0);
        await page.click('[data-oak-tap="a"]');
        expect(await moving()).toBe(0);
      },
      (page) => page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]),
    );
  });

  it('plays its cases, one and all, and marks them with a text and an icon', async () => {
    const input = readSource(join(ENGINE_EXAMPLES, 'compra-con-escenarios.oak')).data;
    if (!isObject(input) || !Array.isArray(input.scenarios)) throw new Error('unread');
    const [good, bad] = input.scenarios.filter(isObject);
    if (!good || !bad) throw new Error('no cases');
    await on(await htmlOf({ ...input, scenarios: [good, { ...bad, expect: 201 }] }, 'cases'), async (page) => {
      await page.click('.oak-play-tab');
      await until(page, 'Como se esperaba: respondió 201 y se esperaba 201');
      expect(await page.$$eval('.oak-play-tab', (tabs) => tabs.map((tab) => tab.getAttribute('aria-label')))).toEqual(['Compra normal. Como se esperaba', 'Tarjeta sin fondos']);
      expect(await page.$('.oak-play-status .oak-play-good')).not.toBeNull();
      const [, , all] = await page.$$('.oak-play-row[role=group] button');
      await all?.click();
      await until(page, '1 de 2 como se esperaba');
      expect(await status(page)).toBe('No es lo esperado: respondió 402 y se esperaba 201 · 1 de 2 como se esperaba');
      expect(await page.$('.oak-play-status .oak-play-bad')).not.toBeNull();
    });
  });

  it('moves the hour of a heat map', async () => {
    await on(await example('mapa-de-calor'), async (page) => {
      const seen = (): Promise<string> => page.$eval('.oak-sheet > svg', (el) => el.textContent ?? '');
      const last = await seen();
      await page.focus('.oak-play input[type=range]');
      await page.keyboard.press('Home');
      expect(await page.$eval('.oak-play output', (el) => el.textContent)).toBe('9');
      expect(await seen()).not.toBe(last);
      await page.keyboard.press('End');
      expect(await seen()).toBe(last);
    });
  });

  it('shows one page at a time, also when one has a meter', async () => {
    const page = (id: string, diagram: JsonObject): JsonObject => ({ id, name: id, diagram });
    const metered: JsonObject = { ...TAPPED, nodes: [{ id: 'a', title: 'A', meter: 'cpu', value: 10 }, { id: 'b', title: 'B' }] };
    const { files } = await exportPages({ type: 'pages', pages: [page('uno', metered), page('dos', TAPPED)] }, '.', dir, 'metered', ['html']);
    await on(readFileSync(files.html ?? '', 'utf8'), async (tab) => {
      const shown = (): Promise<string[]> => tab.$$eval('section', (list) => list.filter((el) => el.getClientRects().length > 0).map((el) => el.id));
      expect(await shown()).toEqual(['uno']);
      await tab.click('.oak-tabs button:nth-child(2)');
      expect(await shown()).toEqual(['dos']);
    });
  });

  it('keeps the pages of a document apart', async () => {
    const page = (id: string, diagram: JsonObject): JsonObject => ({ id, name: id, diagram });
    const { files } = await exportPages({ type: 'pages', pages: [page('uno', TAPPED), page('dos', TAPPED)] }, '.', dir, 'pages', ['html']);
    await on(readFileSync(files.html ?? '', 'utf8'), async (tab) => {
      expect(await tab.$$eval('.oak-panel', (panels) => panels.map((panel) => panel.querySelectorAll('[data-oak-tap]').length))).toEqual([2, 0]);
      await tab.click('.oak-tabs button:nth-child(2)');
      await tab.waitForSelector('#dos [data-oak-tap="a"]');
      await tab.click('#dos [data-oak-tap="a"]');
      await later(1200);
      expect(await tab.$eval('#dos .oak-sheet > svg', (el) => el.textContent)).toContain('Uno');
      expect(await tab.$eval('#uno .oak-sheet > svg', (el) => el.textContent)).not.toContain('Uno');
    });
  });
});

describe('what a page has inside', () => {
  it('has no private value', async () => {
    const input = readSource(join(ENGINE_EXAMPLES, 'compra-con-escenarios.oak')).data;
    expect(JSON.stringify(input)).toContain('Zapatillas');
    const html = await htmlOf({ ...TAPPED, packets: { p: { label: 'Hola', fields: [{ name: 'token', value: 'tok_muy_privado' }] } } }, 'private');
    expect(html).not.toContain('tok_muy_privado');
  });

  it('has no private value of a tap or of a case, and its note says that it is hidden', async () => {
    const to = (value: string): JsonObject => ({ do: 'value', data: 'token', to: value });
    const scenarios = ['uno', 'dos'].map((id) => ({ id, data: { token: `tok_${id}` }, steps: [{ actions: [to(`tok_${id}_despues`)] }] }));
    const html = await htmlOf({ ...TAPPED, taps: [{ on: 'a', actions: [to('tok_toque')] }], scenarios }, 'private-tap');
    expect(html).not.toContain('tok_');
    await on(html, async (page) => {
      await page.evaluate(() => [...document.querySelectorAll('.oak-play button')].find((el) => el.textContent?.includes('dos'))?.dispatchEvent(new MouseEvent('click', { bubbles: true })));
      await page.waitForFunction(() => document.querySelector('.oak-play')?.textContent?.includes('token: •••'));
      expect(await page.$eval('.oak-play', (el) => el.textContent)).not.toContain('•••1');
    });
  });

  it('is what it always was when there is nothing to touch', async () => {
    const { taps: _taps, ...still } = TAPPED;
    const html = await htmlOf(still, 'still');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('oak-play');
  });

  it('cannot end the script with the name of a piece', async () => {
    const evil = { ...TAPPED, nodes: [{ id: 'a', title: '</script><script>window.bad=1</script>' }, { id: 'b', title: 'Bea' }] };
    await on(await htmlOf(evil, 'evil'), async (page) => expect(await page.evaluate(() => 'bad' in window)).toBe(false));
  });
});
