import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ENGINE_EXAMPLES } from '../../../../../../src/test-utils/engine-package';

/** The `.oak` files that the engine brings, by their names. */
export const EXAMPLES: readonly [string, string][] = readdirSync(ENGINE_EXAMPLES)
  .filter((file) => file.endsWith('.oak'))
  .map((file) => [file, readFileSync(join(ENGINE_EXAMPLES, file), 'utf8').replaceAll('\r\n', '\n')]);

/** The number of the line that has these words, from 1. */
export const lineWith = (text: string, words: string, from = 1): number => text.split('\n').findIndex((line, i) => i + 1 >= from && line.includes(words)) + 1;
