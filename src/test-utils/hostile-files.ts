import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect } from 'vitest';
import { exportDiagram } from '../api.js';
import type { MotionPreset } from 'oak-format/engine/motion/types.js';
import { MARK } from 'oak-format/engine/test-utils/hostile.js';
import { readMarkup, type Markup } from './markup.js';

/* What the scene/outputs*.hostile.test.ts files share: they export a file and look for hostile things in what comes out. */

export type Path = readonly (string | number)[];
export const FORMATS = ['svg', 'svg-animated', 'html'] as const;
type Format = (typeof FORMATS)[number];

export const dir = await mkdtemp(join(tmpdir(), 'oak-hostile-'));
let count = 0;
/** Two drawings never write to the same file. */
export const newName = (): string => `d${count++}`;
afterAll(() => rm(dir, { recursive: true, force: true }));

export async function filesOf(data: unknown, formats: readonly Format[] = FORMATS, motion?: MotionPreset): Promise<Record<string, string>> {
  const { files } = await exportDiagram(data, dir, newName(), formats, motion ? { motion } : {});
  const read = await Promise.all(Object.entries(files).map(async ([format, path]) => [format, await readFile(path, 'utf8')] as const));
  return Object.fromEntries(read);
}

const VOID = /<(meta|br|hr)\b([^>]*?)\/?>/g;
/** The fonts of every page; any other link stays, and is not good XML. */
const FONTS = /<link\b[^<>]*\shref="https:\/\/fonts\.(?:googleapis|gstatic)\.com[^"<>]*"[^<>]*>/g;
/** The page as XML, and its scripts apart: HTML does not close its empty tags and lets a mark go without a value. */
function readPage(html: string): Markup & { scripts: string[] } {
  const scripts: string[] = [];
  const rest = html
    .replace(/^\s*<!doctype html>\s*/i, '')
    .replace(/<script\b[^>]*>([\s\S]*?)<\/script>/g, (_whole, body: string) => (scripts.push(body), ''))
    .replace(FONTS, '')
    .replace(VOID, '<$1$2/>')
    .replace(/(<[a-z][\w:-]*(?:\s+[\w:-]+="[^"]*")*\s+data-body)(?=[\s/>])/g, '$1=""');
  return { ...readMarkup(rest), scripts };
}

export const readFileOf = (format: string, text: string): Markup & { scripts: string[] } => (format === 'html' ? readPage(text) : { ...readMarkup(text), scripts: [] });

/** Where a text of the person may be besides what is seen: marks that no browser runs. */
const HARMLESS = /@(?:data-[\w-]+|aria-label|title|id|aria-controls)$/;

/** The file is good markup, and nothing of the person is in its rules, in its scripts or in an attribute that does something. */
export function expectHarmless(format: string, text: string, what: string): Markup & { scripts: string[] } {
  const read = readFileOf(format, text);
  expect(read.problem, `${what} (${format})`).toBeUndefined();
  expect(read.css, `${what} (${format})`).not.toContain(MARK);
  for (const [place, values] of read.attributes) {
    if (HARMLESS.test(place)) continue;
    for (const value of values) expect(value, `${what} (${format}) ${place}`).not.toContain(MARK);
    if (/@(?:href|src|xlink:href)$/.test(place)) for (const value of values) expect(value, `${what} (${format}) ${place}`).toMatch(/^(?:#|data:)/);
    expect(place, what).not.toMatch(/@on/i);
  }
  for (const script of read.scripts) expect(() => new Function(script), what).not.toThrow();
  return read;
}
