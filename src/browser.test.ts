import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as Effect from 'effect/Effect';
import { afterAll, describe, expect, it } from 'vitest';
import { browser, closeBrowser, launchFirst, withPage, withStage } from './browser.js';
import { OutsideFailure } from './effects.js';

const PAGE = '<!doctype html><title>hola</title>';
const kill = async (): Promise<void> => void (await browser()).process()?.kill('SIGKILL');

describe('launchFirst', () => {
  const start = (path: string): Effect.Effect<string, OutsideFailure> =>
    path.startsWith('roto') ? Effect.fail(new OutsideFailure({ message: `${path} no parte`, transient: false })) : Effect.succeed(path);

  it('takes the next browser when one does not start', async () => {
    expect(await Effect.runPromise(launchFirst(['roto', 'edge', 'chromium'], start))).toBe('edge');
    await expect(Effect.runPromise(launchFirst(['roto 1', 'roto 2'], start))).rejects.toThrow('roto 2 no parte');
  });

  it('says how to fix it when there is none', async () => {
    await expect(Effect.runPromise(launchFirst([], start))).rejects.toThrow('CHROME_PATH');
  });
});

describe('the shared browser', () => {
  afterAll(closeBrowser);

  it('starts another one after it dies', async () => {
    const first = await browser();
    const gone = new Promise((done) => first.once('disconnected', done));
    await kill();
    await gone;
    expect(await withPage((page) => page.evaluate(() => 1 + 1))).toBe(2);
    expect(await browser()).not.toBe(first);
  });

  it('repeats the work when the browser or the page dies halfway, once', async () => {
    let tries = 0;
    const title = await withStage(PAGE, async (page, url) => {
      if (++tries === 1) await kill();
      await page.goto(url);
      return page.title();
    });
    expect([title, tries]).toEqual(['hola', 2]);

    tries = 0;
    const crashing = withPage(async (page) => {
      tries++;
      page.goto('chrome://crash').catch(() => undefined);
      await page.evaluate(() => new Promise(() => undefined));
    });
    await expect(crashing).rejects.toThrow('Page crashed');
    expect(tries).toBe(2);
  });

  it('does not repeat a mistake of the work, and always removes its file', async () => {
    let tries = 0;
    let file = '';
    const wrong = withStage(PAGE, async (_page, url) => {
      tries++;
      file = fileURLToPath(url);
      expect(existsSync(file)).toBe(true);
      throw new Error('No encontré .hoja en la página.');
    });
    await expect(wrong).rejects.toThrow('No encontré .hoja');
    expect([tries, existsSync(file)]).toEqual([1, false]);
  });
});
