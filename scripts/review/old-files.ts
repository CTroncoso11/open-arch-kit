import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Json } from 'oak-format/engine/model/model.js';
import type { DiagramSpec, RenderedDiagram } from 'oak-format/engine/types.js';
import { exampleCases, exampleFile, ROOT } from '../browser-lab.js';
import { casesFrom, partOf, savedCases, type Mismatch, type ReviewCheck, type SavedCase } from './lib.js';

/*
 * `npm run review -- old-files` compares the tree with `cases/old-files/reference.json`.
 * `npm run review -- old-files --accept` writes a new reference from the tree; with `--head`, from the last commit.
 */

const FOLDER = 'old-files';
const CASES = join(ROOT, 'scripts', 'review', 'cases', FOLDER);
const REFERENCE = join(CASES, 'reference.json');
/** What a tree needs to read and draw. */
const TREE_PARTS = ['src', 'assets', 'package.json', 'tsconfig.json'];
const PRESETS = [undefined, 'build', 'walkthrough', 'pulse'] as const;

/** In this order: the first that differs is the one told. The exported file goes last, a change of the theme is only there. */
const OUTPUTS = ['read', 'svg', 'oak', 'motion', 'export'] as const;
type Output = (typeof OUTPUTS)[number];
type Outputs = Record<Output, string>;
const LABELS: Record<Output, string> = { read: 'data and strict check', svg: 'SVG', oak: '.oak text', motion: 'animation', export: 'exported SVG' };

type Hashes = Outputs & { input: string };

interface Reference {
  /** The last commit when it was written. */
  commit: string;
  from: 'head' | 'tree';
  cases: Record<string, Hashes>;
}

type OldCase = { file: string; doc: Json };

const unixText = (text: string): string => text.replace(/\r\n?/g, '\n');
const hashOf = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 16);
const textOf = ({ doc }: OldCase): string => (typeof doc === 'string' ? doc : `${JSON.stringify(doc, null, 2)}\n`);
const caseOf = (file: string, text: string): OldCase => ({ file, doc: extname(file) === '.json' ? (JSON.parse(text) as Json) : unixText(text) });

/** In `.oak` the header line says it: `format 3`, or `[format: 3]` in pages. */
const isFormat3 = (text: string, file: string): boolean =>
  extname(file) === '.json' ? (JSON.parse(text) as { format?: number }).format === 3 : /\bformat:? 3\b/.test(unixText(text).split('\n').find((line) => !/^\s*(#|$)/.test(line)) ?? '');

/** The files of the fixed set: the examples without format 3 and the stored cases. */
function fixedSet(): OldCase[] {
  const named = (folder: string, list: readonly Pick<SavedCase, 'name' | 'text'>[]): OldCase[] =>
    list.filter(({ name, text }) => !isFormat3(text, name)).map(({ name, text }) => caseOf(`${folder}/${name}`, text));
  return [...named('examples', exampleCases()), ...named('cases', savedCases(FOLDER).filter(({ name }) => name !== 'reference.json'))];
}

/** Reads and draws with the code of the tree at `root`. */
async function treeAt(root: string): Promise<(input: OldCase) => Promise<Outputs>> {
  /** A tree without the file has the engine as a package. */
  const load = <T>(path: string): Promise<T> => {
    const own = join(root, 'src', path);
    return import(existsSync(own) ? pathToFileURL(own).href : `oak-format/engine/${path.replace(/\.ts$/, '.js')}`) as Promise<T>;
  };
  const { langFrom } = await load<typeof import('oak-format/engine/i18n/lang.js')>('i18n/lang.ts');
  const { loadSource, sourceFormat } = await load<typeof import('../../src/source.js')>('source.ts');
  const { checkDiagram } = await load<typeof import('oak-format/engine/read-diagram.js')>('read-diagram.ts');
  const { writeSource } = await load<typeof import('../../src/write-source.js')>('write-source.ts');
  const { parseDiagram, renderDiagram } = await load<typeof import('oak-format/engine/render/index.js')>('render/index.ts');
  const { parsePages, renderPages } = await load<typeof import('../../src/pages.js')>('pages.ts');
  const { isPagesInput } = await load<typeof import('../../src/live-pages.js')>('live-pages.ts');
  const { applyMotion, timelineDurationMs } = await load<typeof import('oak-format/engine/motion/index.js')>('motion/index.ts');
  const { motionOptionsOf, pageMotionOf } = await load<typeof import('oak-format/engine/motion/options.js')>('motion/options.ts');
  const { standaloneSvg } = await load<typeof import('oak-format/engine/standalone-svg.js')>('standalone-svg.ts');
  langFrom(() => 'es');

  async function drawn(data: unknown): Promise<{ spec: DiagramSpec; rendered: RenderedDiagram }[]> {
    if (isPagesInput(data)) return renderPages(parsePages(data), exampleFile);
    const spec = parseDiagram(data);
    return [{ spec, rendered: await renderDiagram(spec) }];
  }

  const animated = ({ spec, rendered: { svg } }: { spec: DiagramSpec; rendered: RenderedDiagram }): string[] => [
    ...PRESETS.map((motion) => {
      const options = motionOptionsOf(spec, { motion, hover: true });
      return `${timelineDurationMs(svg, options)}\n${applyMotion(svg, options)}`;
    }),
    applyMotion(svg, pageMotionOf(spec)),
  ];

  /** An error is an output too: it has to stay the same. */
  const attempt = async (work: () => string | Promise<string>): Promise<string> => {
    try {
      return unixText(await work());
    } catch (error) {
      return `error: ${error instanceof Error ? error.message : String(error)}`;
    }
  };

  return async (input) => {
    const text = textOf(input);
    const loaded = loadSource(text, sourceFormat(text, input.file));
    if (loaded.errors.length > 0) {
      const wrong = `error: ${loaded.errors.map(({ message }) => message).join('\n')}`;
      return { read: wrong, svg: wrong, oak: wrong, motion: wrong, export: wrong };
    }
    let pages: ReturnType<typeof drawn> | undefined;
    const each = (write: (page: Awaited<ReturnType<typeof drawn>>[number]) => string): Promise<string> => attempt(async () => (await (pages ??= drawn(loaded.data))).map(write).join('\n'));
    return {
      read: await attempt(() => {
        checkDiagram(loaded.data);
        return JSON.stringify(loaded.data);
      }),
      svg: await each(({ rendered }) => `${rendered.svg}\n${rendered.legend}`),
      oak: await attempt(() => writeSource(loaded.data as Parameters<typeof writeSource>[0], 'oak')),
      motion: await each((page) => animated(page).join('\n')),
      export: await each(({ rendered }) => standaloneSvg(rendered.svg, {})),
    };
  };
}

type Tree = Awaited<ReturnType<typeof treeAt>>;

const git = (...args: string[]): string => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: 'pipe', timeout: 30_000 }).trim();

/** The tree of a commit in `into`; its packages are those of the repo, found from there upwards. */
async function commitTree(commit: string, into: string): Promise<Tree> {
  rmSync(into, { recursive: true, force: true });
  mkdirSync(into, { recursive: true });
  git('archive', '--format=tar', '-o', join(into, 'tree.tar'), commit, ...TREE_PARTS);
  execFileSync('tar', ['-xf', 'tree.tar'], { cwd: into, timeout: 30_000 });
  rmSync(join(into, 'tree.tar'));
  return treeAt(into);
}

const readReference = (): Reference | undefined => (existsSync(REFERENCE) ? (JSON.parse(readFileSync(REFERENCE, 'utf8')) as Reference) : undefined);

const hashesOf = (input: OldCase, outputs: Outputs): Hashes => ({
  input: hashOf(textOf(input)),
  read: hashOf(outputs.read),
  svg: hashOf(outputs.svg),
  oak: hashOf(outputs.oak),
  motion: hashOf(outputs.motion),
  export: hashOf(outputs.export),
});

const changedIn = (before: Hashes, after: Hashes): (Output | 'input')[] => (['input', ...OUTPUTS] as const).filter((key) => before[key] !== after[key]);

const changed = (output: Output, difference: Pick<Mismatch, 'expected' | 'got'>): Mismatch => ({ what: `the ${LABELS[output]} of a file without format 3 changed`, ...difference });

export const check: ReviewCheck = {
  name: 'old-files',
  about: 'Files of format 1 and 2 read, write, draw and move as before.',
  async run(review) {
    process.env.TZ = 'UTC';
    const reference = readReference();
    if (!reference) {
      review.fault({ what: 'there is no reference', expected: REFERENCE, got: 'no file; write it with: npm run review -- old-files --accept --head' });
      return;
    }
    const set = fixedSet();
    const onDisk = new Map(set.map((input) => [input.file, hashOf(textOf(input))]));
    for (const file of Object.keys(reference.cases).filter((name) => !onDisk.has(name))) {
      review.fault({ what: 'a file of the reference is gone', expected: file, got: 'it is not in the set, or it has format 3 now' });
    }
    const fresh = set.filter(({ file }) => !Object.hasOwn(reference.cases, file)).map(({ file }) => file);
    if (fresh.length > 0) review.note(`not in the reference, so not checked: ${fresh.join(', ')}`);

    const now = await treeAt(ROOT);
    let old: Promise<Tree | undefined> | undefined;
    /** The files whose old outputs are those of the reference: only they can be made smaller. */
    const proven = new Set<string>();
    const oldTree = (): Promise<Tree | undefined> =>
      (old ??= commitTree(reference.commit, join(review.dir, 'old')).catch((error: unknown) => {
        review.note(`the old code is not there, so inputs stay whole: ${String(error)}`);
        return undefined;
      }));

    async function compare(input: OldCase): Promise<Mismatch | undefined> {
      const before = reference?.cases[input.file];
      if (!before) return undefined;
      const hash = hashOf(textOf(input));
      const isWhole = hash === onDisk.get(input.file);
      if (isWhole && hash !== before.input) return { what: 'a file of the set was edited', expected: `${input.file} with hash ${before.input}`, got: `${hash}; accept it with: npm run review -- old-files --accept` };
      const outputs = await now(input);
      if (isWhole) {
        const output = OUTPUTS.find((key) => hashOf(outputs[key]) !== before[key]);
        if (!output) return undefined;
        const was = await (await oldTree())?.(input);
        if (was && hashOf(was[output]) === before[output]) {
          proven.add(input.file);
          return changed(output, partOf(was[output], outputs[output]));
        }
        return changed(output, { expected: `hash ${before[output]} (${input.file})`, got: `hash ${hashOf(outputs[output])}` });
      }
      const was = await (await oldTree())?.(input);
      const output = was && OUTPUTS.find((key) => !was[key].startsWith('error: ') && was[key] !== outputs[key]);
      return was && output ? changed(output, partOf(was[output], outputs[output])) : undefined;
    }

    await review.each<OldCase>({
      name: 'files',
      ...casesFrom(set.filter(({ file }) => Object.hasOwn(reference.cases, file))),
      accepts: ({ file, doc }) => proven.has(file) && doc !== undefined,
      test: compare,
      ending: '.json',
    });
  },
};

/** Writes the reference on purpose and tells what is different in it. */
export async function accept(fromHead: boolean): Promise<void> {
  process.env.TZ = 'UTC';
  const commit = git('rev-parse', 'HEAD');
  const work = join(ROOT, 'out', 'review', 'old-files-accept');
  const before = readReference();
  const set = fixedSet();
  const now = await treeAt(ROOT);
  const source = fromHead ? await commitTree(commit, work) : now;
  const cases: Record<string, Hashes> = {};
  const apart: string[] = [];
  for (const input of set) {
    const hashes = hashesOf(input, await source(input));
    cases[input.file] = hashes;
    if (!fromHead) continue;
    const different = changedIn(hashes, hashesOf(input, await now(input)));
    if (different.length > 0) apart.push(`  ${input.file}: ${different.join(', ')}`);
  }
  rmSync(work, { recursive: true, force: true });
  const reference: Reference = { commit, from: fromHead ? 'head' : 'tree', cases };
  mkdirSync(CASES, { recursive: true });
  writeFileSync(REFERENCE, `${JSON.stringify(reference, null, 2)}\n`);

  const lines = [...new Set([...Object.keys(before?.cases ?? {}), ...Object.keys(cases)])].sort().flatMap((file) => {
    const [was, is] = [before?.cases[file], cases[file]];
    if (!was) return [`  added ${file}`];
    if (!is) return [`  removed ${file}`];
    const different = changedIn(was, is);
    return different.length > 0 ? [`  changed ${file}: ${different.join(', ')}`] : [];
  });
  console.log(`${Object.keys(cases).length} files from ${fromHead ? `the commit ${commit.slice(0, 7)}` : 'the tree'}.`);
  console.log(lines.length > 0 ? `Against the reference before:\n${lines.join('\n')}` : 'Nothing changed in the reference.');
  if (fromHead) console.log(apart.length > 0 ? `The tree differs from that commit:\n${apart.join('\n')}` : 'The tree and that commit agree in every file.');
}
