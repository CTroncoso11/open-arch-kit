import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

/** By its package.json: the bundle of the npm package puts this code at another depth than the source. */
const packageFolder = (folder: string): string => (existsSync(join(folder, 'package.json')) ? folder : packageFolder(dirname(folder)));

/** The repository root (holds assets/, docs/ and cloud/), as a path on disk. */
export const ROOT = packageFolder(dirname(fileURLToPath(import.meta.url)));

/** The version of this package, as published. */
export const packageVersion = (): string => z.object({ version: z.string() }).parse(JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))).version;

/** The built panel. */
export const WEB_DIR = join(ROOT, 'dist', 'web');
