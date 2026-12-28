import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { ENGINE_LIB } from '../../src/test-utils/engine-package.ts';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const ENGINE = 'oak-format';

const textIn = (folder: string, path: string): string => readFileSync(join(folder, path), 'utf8').replaceAll('\r\n', '\n');

const LICENCE = textIn(ROOT, 'LICENSE.md');
const OWN_LINES = LICENCE.split('\n').filter((line) => /^(?:Required Notice|Licensor Line of Business):/.test(line));

/** It goes at the start of each built file, so that a file that is copied alone still says whose it is. The `!` tells the tools that make files smaller to keep it. */
export const OWN_NOTICE = `/*! Oak
${OWN_LINES.join('\n')}
Licence: https://polyformproject.org/licenses/shield/1.0.0
The parts made by other people keep their own licence: see the THIRD_PARTY and THIRD-PARTY-LICENSES files. */`;

const PACKAGE = /^(.*[\\/]node_modules[\\/]((?:@[^\\/]+[\\/])?[^.\\/][^\\/]*))[\\/]/;
const LICENCE_FILE = /^(?:licen[cs]e|copying)/i;
const LICENCE_CHAPTER = /^#+ *licen[cs]e\b.*\n([\s\S]*?)(?=^#|(?![\s\S]))/im;

interface PackageAbout {
  version: string;
  license?: unknown;
  repository?: string | { url: string };
}

/** The licence of a library, from its own files: some have it only in their README, and some with a well-known licence have only its name. */
function licenceText(folder: string, licence: unknown): string | undefined {
  const files = readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isFile()).map(({ name }) => name);
  const text = (file: string): string => readFileSync(join(folder, file), 'utf8').trim();
  const own = files.filter((file) => LICENCE_FILE.test(file) || /^notice(?:\.(?:md|txt))?$/i.test(file)).map(text);
  if (own.length > 0) return own.join('\n\n');
  const readme = files.find((file) => /^readme(?:\.md)?$/i.test(file));
  const chapter = readme === undefined ? undefined : LICENCE_CHAPTER.exec(text(readme).replaceAll('\r\n', '\n'))?.[1]?.trim();
  if (chapter?.includes('Permission is hereby granted')) return chapter;
  return licence === 'Apache-2.0' ? textIn(ENGINE_LIB, 'notices/Apache-2.0.txt').trim() : undefined;
}

function libraryNotice(name: string, folder: string): string {
  const { version, license, repository }: PackageAbout = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
  const text = licenceText(folder, license);
  if (text === undefined) throw new Error(`${name} goes inside a built file and has no licence text.`);
  const source = typeof repository === 'object' ? repository.url : repository;
  return `${name}@${version} (${typeof license === 'string' ? license : 'see its text'})\n${source === undefined ? '' : `Source code: ${source.replace(/^git\+/, '')}\n`}\n${text}\n`;
}

type Bundle = Readonly<Record<string, { type: 'asset' } | { type: 'chunk'; moduleIds: readonly string[] }>>;

/** The licences of the libraries that end inside the built files: most of them ask for their text to go with each copy. */
export function libraryLicences(): { collect: Plugin; write: Plugin } {
  const folders = new Map<string, string>();
  const add = (bundle: Bundle): void => {
    for (const file of Object.values(bundle)) {
      for (const id of file.type === 'chunk' ? file.moduleIds : []) {
        const [, folder, name] = PACKAGE.exec(id.replace(/^\0/, '')) ?? [];
        if (folder !== undefined && name !== undefined && name !== ENGINE) folders.set(name.replaceAll('\\', '/'), folder);
      }
    }
  };
  return {
    /** For a build whose files go with those of another one, like the workers of the panel. */
    collect: { name: 'oak-libraries', apply: 'build', generateBundle: (_options, bundle) => add(bundle) },
    write: {
      name: 'oak-library-licences',
      apply: 'build',
      generateBundle(_options, bundle) {
        add(bundle);
        const texts = [...folders].sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, folder]) => libraryNotice(name, folder));
        this.emitFile({ type: 'asset', fileName: 'THIRD-PARTY-LICENSES.txt', source: texts.join(`\n${'-'.repeat(80)}\n\n`) });
      },
    },
  };
}

/** The notices of the editor, and after them those of the engine without its title and its introduction. */
export function thirdPartyNotices(): string {
  const engine = textIn(ENGINE_LIB, 'THIRD_PARTY.md');
  return `${textIn(ROOT, 'THIRD_PARTY.md').trimEnd()}\n\n${engine.slice(engine.indexOf('## '))}`;
}

/** The panel goes to each browser, and with it the notices that its licence and those of its parts ask for. */
export function panelNotices(): Plugin {
  const notices = thirdPartyNotices();
  const linked = [...notices.matchAll(/\]\(((?:assets|notices)\/[^)]+)\)/g)].map(([, path = '']) => path);
  const files = new Map([['LICENSE.txt', LICENCE], ['THIRD_PARTY.txt', notices], ...['notices/Apache-2.0.txt', ...linked].map((path) => [path, textIn(ENGINE_LIB, path)] as const)]);
  return {
    name: 'oak-notices',
    apply: 'build',
    transformIndexHtml: (html) => html.replace(/<html\b/i, (start) => `<!--${OWN_NOTICE.slice('/*!'.length, -'*/'.length)}-->\n${start}`),
    generateBundle() {
      for (const [fileName, source] of files) this.emitFile({ type: 'asset', fileName, source });
    },
  };
}
