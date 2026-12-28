import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, it } from 'vitest';
import { exportDiagram } from './api.js';
import { closeBrowser, htmlToFrames } from './browser.js';
import { decodePng } from './live-motion.js';
import { frameLoop } from 'oak-format/engine/motion-encode/loop.js';

const SPEC = { type: 'flow', nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], edges: [{ from: 'a', to: 'b' }] };
const dir = mkdtempSync(join(tmpdir(), 'oak-motion-gif-'));

afterAll(async () => {
  await closeBrowser();
  rmSync(dir, { recursive: true, force: true });
});

const framesIn = (gif: Buffer): number => gif.filter((b, i) => b === 0x21 && gif[i + 1] === 0xf9 && gif[i + 2] === 0x04).length;

it('a GIF with a preset covers the whole timeline, longer than the 2 s dash loop', { timeout: 90_000 }, async () => {
  const plain = readFileSync((await exportDiagram(SPEC, dir, 'plain', ['gif'])).files.gif ?? '');
  const timed = readFileSync((await exportDiagram(SPEC, dir, 'timed', ['gif'], { motion: 'build' })).files.gif ?? '');
  expect(framesIn(plain)).toBe(40);
  expect(framesIn(timed)).toBeGreaterThan(40);
});

it.each([
  ['a packet and then a change', 1150, [{ do: 'send', packet: 'p', path: ['a', 'b'], then: [{ do: 'set', on: 'b', look: { fill: '#0000ff' } }] }], { fill: '#0000ff' }],
  ['a packet alone', 900, [{ do: 'send', packet: 'p', path: ['a', 'b'] }], {}],
])('a file that plays one time ends with %s, as the drawing with its last look', { timeout: 90_000 }, async (_name, ms, actions, last) => {
  const file = { ...SPEC, format: 2, packets: { p: { label: 'Pago', shape: 'pill', size: 24 } } };
  const { files } = await exportDiagram({ ...file, animate: { preset: 'scene', loop: false, steps: [{ actions }] } }, dir, 'once', ['gif', 'html']);
  const still = await exportDiagram({ ...file, nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B', ...last }] }, dir, 'still', ['png'], { scale: 1 });
  const frames = await htmlToFrames(readFileSync(files.html ?? '', 'utf8'), { selector: '.oak-sheet', scale: 1, transparent: false, ...frameLoop(ms, { scene: true, once: true }) });
  expect(framesIn(readFileSync(files.gif ?? ''))).toBe(frames.length);
  const [end, wanted] = [frames.at(-1), still.png].map((png) => decodePng(png ?? Buffer.alloc(0)));
  expect([end?.width, end?.height]).toEqual([wanted?.width, wanted?.height]);
  // The edge of a letter is smoothed in another way over a layer that has moved.
  const isOther = (value: number, i: number): boolean => Math.abs(value - (wanted?.data[i] ?? 0)) > 100;
  expect(end?.data.filter(isOther).length).toBeLessThan(12);
});
