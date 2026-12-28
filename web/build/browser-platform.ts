import { createRequire } from 'node:module';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizePath, type Plugin } from 'vite';

const PLATFORM_SPECIFIER = 'oak-format/engine/platform/index.js';
const PLATFORM_INDEX = normalizePath(createRequire(import.meta.url).resolve(PLATFORM_SPECIFIER));
const BROWSER_PLATFORM = normalizePath(fileURLToPath(new URL('../src/drawing/platform.ts', import.meta.url)));

function isPlatformIndex(path: string): boolean {
  return isAbsolute(path) && normalizePath(resolve(path)) === PLATFORM_INDEX;
}

export function targetsPlatformIndex(source: string, importer: string | undefined): boolean {
  if (source === PLATFORM_SPECIFIER || isPlatformIndex(source)) return true;
  if (!source.startsWith('.') || !importer) return false;
  const cleanImporter = importer.split('?')[0] ?? importer;
  if (cleanImporter.startsWith('\0')) return false;
  return isPlatformIndex(resolve(dirname(cleanImporter), source));
}

/** Replaces the Node platform module with the browser one in the panel and its workers. */
export function browserPlatform(): Plugin {
  return {
    name: 'oak-browser-platform',
    enforce: 'pre',
    resolveId(source, importer) {
      if (process.env.VITEST) return null;
      return targetsPlatformIndex(source, importer) ? BROWSER_PLATFORM : null;
    },
  };
}
