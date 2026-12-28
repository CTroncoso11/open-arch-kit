import { readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

/** What the engine reads by its path, inside the installed package: `assets`, `examples`, `notices` and `src`. */
export const ENGINE_LIB = join(dirname(createRequire(import.meta.url).resolve('oak-format/package.json')), 'lib');

export const ENGINE_SRC = join(ENGINE_LIB, 'src');
export const ENGINE_ASSETS = join(ENGINE_LIB, 'assets');
export const ENGINE_ICONS = join(ENGINE_ASSETS, 'icons');
export const ENGINE_EXAMPLES = join(ENGINE_LIB, 'examples');

/** Each import of the engine and its file, for `followImports`: without them the graph stops at the package. */
export const ENGINE_ALIASES: Readonly<Record<string, string>> = Object.fromEntries(
  readdirSync(ENGINE_SRC, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.js'))
    .map((file) => [`oak-format/engine/${file.replaceAll('\\', '/')}`, join(ENGINE_SRC, file)]),
);
