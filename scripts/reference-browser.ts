import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
import type { PngOptions } from '../src/browser.js';

const CANDIDATES = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter((path): path is string => typeof path === 'string' && path.length > 0);

let shared: Promise<Browser> | undefined;

async function launchOne(executablePath: string): Promise<Browser> {
  return puppeteer.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--disable-lcd-text'],
  });
}

async function launchReferenceBrowser(): Promise<Browser> {
  const errors: string[] = [];
  for (const executablePath of CANDIDATES.filter((path) => existsSync(path))) {
    try {
      return await launchOne(executablePath);
    } catch (err) {
      errors.push(`${executablePath}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  throw new Error(`No reference browser started (${errors.length > 0 ? errors.join('; ') : 'no Chrome/Edge found'}).`);
}

function referenceBrowser(): Promise<Browser> {
  if (shared) return shared;
  const starting = launchReferenceBrowser();
  starting.catch(() => {
    if (shared === starting) shared = undefined;
  });
  shared = starting;
  return starting;
}

export async function closeReferenceBrowser(): Promise<void> {
  const closing = shared;
  shared = undefined;
  const browser = await closing?.catch(() => undefined);
  if (browser) await browser.close();
}

/** Takes the server reference screenshot with LCD text smoothing off, so it matches a canvas's grayscale text. */
export async function htmlToPngReference(html: string, outPath: string, opts: PngOptions = {}): Promise<Buffer> {
  const file = join(tmpdir(), `oak-export-ref-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.html`);
  writeFileSync(file, html);
  let page: Page | undefined;
  try {
    const browser = await referenceBrowser();
    page = await browser.newPage();
    await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: opts.scale ?? 2 });
    await page.goto(pathToFileURL(file).href, { waitUntil: 'networkidle0', timeout: 30000 });
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    const target = opts.selector ? await page.$(opts.selector) : null;
    const transparent = opts.transparent ?? false;
    const options = { type: 'png' as const, omitBackground: transparent };
    const capture = target ? await target.screenshot(options) : await page.screenshot({ ...options, fullPage: true });
    const out = Buffer.from(capture);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, out);
    return out;
  } finally {
    if (page) await page.close().catch(() => undefined);
    rmSync(file, { force: true });
  }
}
