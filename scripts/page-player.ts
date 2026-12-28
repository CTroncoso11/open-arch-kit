/**
 * Builds assets/page-player.js: the player that goes inside an HTML file with something to touch. It is the same code that the
 * editor plays with, without what only reads or orders a diagram. Run it after a change in src/player or in oak-format;
 * `--check` only says whether the file is the one that the sources give.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPagePlayer } from './page-player-build.js';

const OUT = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'assets', 'page-player.js');
const code = await buildPagePlayer();
if (process.argv.includes('--check')) {
  if (readFileSync(OUT, 'utf8') !== code) throw new Error('assets/page-player.js is old: run `npx tsx scripts/page-player.ts`');
} else writeFileSync(OUT, code);
console.log(`page-player.js: ${Math.round(code.length / 1024)} KB`);
