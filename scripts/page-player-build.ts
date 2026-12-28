import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, type BuildOptions, type Plugin } from 'esbuild';
import { OWN_NOTICE } from '../web/build/notices.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PLATFORM = join(ROOT, 'src', 'player', 'page', 'platform.ts');

/** They only say what is wrong in a file, and a page brings one that was already read. */
const UNSAID = /[\\/]src[\\/]i18n[\\/](?:es|en)[\\/](?:server|dsl|model|look|own-icon|commands|convert|animation|scene)\.[jt]s$/;

const SILENT = 'const silent = new Proxy(() => "", { get: (_target, key) => (key === Symbol.toPrimitive ? () => "" : key === Symbol.iterator ? () => [][Symbol.iterator]() : silent), apply: () => "" });';

/*
 * Zod weighs a third of the player, and a page brings a file that was already read: its schemas only have to say that
 * something is there, and to drop the keys that an object schema does not have.
 */
const CHECKED = `const made = (keys, options) => {
  const read = (value) => {
    if (keys === undefined) return { success: value !== undefined, data: value };
    if (typeof value !== "object" || value === null || Array.isArray(value)) return { success: false, data: undefined };
    return { success: true, data: Object.fromEntries(keys.filter((key) => value[key] !== undefined).map((key) => [key, value[key]])) };
  };
  const schema = new Proxy({}, { get: (_target, name) => (name === "safeParse" ? read : name === "options" ? options : () => schema) });
  return schema;
};
export const z = new Proxy({}, { get: (_target, name) => (first) => made(name === "object" ? Object.keys(first) : undefined, name === "enum" ? first : undefined) });`;

const forPages: Plugin = {
  name: 'for-pages',
  setup({ onLoad, onResolve }) {
    onResolve({ filter: /[\\/]platform[\\/]index\.js$/ }, () => ({ path: PLATFORM }));
    onResolve({ filter: /^zod$/ }, () => ({ path: 'zod', namespace: 'checked' }));
    onLoad({ filter: /^zod$/, namespace: 'checked' }, () => ({ contents: CHECKED }));
    onLoad({ filter: UNSAID }, ({ path }) => {
      const names = [...readFileSync(path, 'utf8').matchAll(/^export const (\w+)/gm)].map(([, name = '']) => name);
      return { contents: `${SILENT}\n${names.map((name) => `export const ${name} = silent;`).join('\n')}` };
    });
  },
};

const options = (): BuildOptions => ({
  entryPoints: [join(ROOT, 'src', 'player', 'page', 'main.ts')],
  absWorkingDir: ROOT,
  bundle: true,
  minify: true,
  write: false,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  charset: 'utf8',
  legalComments: 'none',
  plugins: [forPages],
});

export async function buildPagePlayer(): Promise<string> {
  const { outputFiles = [] } = await build(options());
  return `${OWN_NOTICE}\n${outputFiles[0]?.text ?? ''}`;
}
