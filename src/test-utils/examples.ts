import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../root.js';
import { ENGINE_EXAMPLES } from './engine-package.js';

/** The examples of the engine come in its package; a few stay here. */
export const EXAMPLE_DIRS: readonly string[] = [join(ROOT, 'examples'), ENGINE_EXAMPLES];

/** The name and the path of every example. */
export const EXAMPLES: readonly (readonly [name: string, path: string])[] = EXAMPLE_DIRS.flatMap((dir) => readdirSync(dir).sort().map((name) => [name, join(dir, name)] as const));
