import { readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { baseName, byText, type SourceFile } from './model.js';

/** Folders that are never read, at any depth. Names that start with `.` are skipped by their own rule. */
const SKIP_DIRS = new Set([
  // JavaScript
  'node_modules', 'bower_components', 'jspm_packages', 'dist', 'build', 'out',
  // Python
  '__pycache__', '__pypackages__', 'venv', 'site-packages',
  // Go, PHP and Ruby dependencies
  'vendor',
  // Rust and Java build output
  'target',
  // coverage and test or story reports
  'coverage', 'htmlcov', 'playwright-report', 'test-results', 'allure-results', 'allure-report', 'storybook-static',
  // temporary files
  'tmp', 'temp',
]);
/** Build output of a .NET project: skipped only next to a project file, since `bin/` holds scripts elsewhere. */
const DOTNET_OUTPUT = new Set(['bin', 'obj']);
const DOTNET_PROJECT = /\.(?:cs|fs|vb)proj$/;
const MANIFEST =
  /^(?:package\.json|go\.mod|pyproject\.toml|requirements[\w.-]*\.txt|pom\.xml|build\.gradle(?:\.kts)?|Dockerfile[\w.-]*|(?:docker-)?compose[\w.-]*\.ya?ml|tsconfig\.json|pnpm-workspace\.yaml|[\w.-]+\.(?:cs|fs|vb)proj|[\w.-]+\.sln|Directory\.Packages\.props|Gemfile|composer\.json|Cargo\.toml)$/;
const SOURCE = /\.(?:[cm]?[jt]sx?|vue|svelte|py|go|java|kts?|cs|vb|fs|php|rb|rs)$/;
/** Folder names that hold test code. */
const TEST_DIRS = new Set([
  // any ecosystem
  'test', 'tests', 'e2e', 'fixtures',
  // JavaScript (Jest)
  '__tests__', '__mocks__',
  // Go
  'testdata',
]);
/** .NET test projects. */
const TEST_DIR = /\.(?:Unit|Integration|Functional)?Tests?$/;

/** How the stem (the name without its extension) of a test or declaration file starts, ends or reads. */
interface StemRule {
  starts?: string;
  ends?: string;
  names?: readonly string[];
}

/** TypeScript declarations: `.d.ts`, `.d.mts`, `.d.cts`. */
const DECLARATION: StemRule = { ends: '.d' };
/** The rules of one language, by file extension. */
const STEM_RULES: ReadonlyMap<string, StemRule> = new Map<string, StemRule>([
  ['go', { ends: '_test' }],
  ['py', { starts: 'test_', ends: '_test' }],
  ['rb', { ends: '_spec', names: ['spec_helper', 'rails_helper'] }],
  ['ts', DECLARATION],
  ['mts', DECLARATION],
  ['cts', DECLARATION],
]);
const MAX_BYTES = 256 * 1024;
const BINARY_PROBE = 8000;
const PARALLEL_READS = 32;
export const DEFAULT_MAX_FILES = 4000;

export type FileRole = 'manifest' | 'source';

export function fileRole(path: string): FileRole | undefined {
  // Lock files get no role: neither pattern accepts their names.
  const name = baseName(path);
  if (MANIFEST.test(name)) return 'manifest';
  return SOURCE.test(name) ? 'source' : undefined;
}

const isTestFolder = (name: string): boolean => TEST_DIRS.has(name) || TEST_DIR.test(name);

function isTestFileName(name: string): boolean {
  const dot = name.lastIndexOf('.');
  const stem = name.slice(0, dot);
  // In every language.
  if (stem.endsWith('.test') || stem.endsWith('.spec')) return true;
  const rule = STEM_RULES.get(name.slice(dot + 1));
  if (!rule) return false;
  return (
    (rule.starts !== undefined && stem.startsWith(rule.starts)) ||
    (rule.ends !== undefined && stem.endsWith(rule.ends)) ||
    (rule.names?.includes(stem) ?? false)
  );
}

/** Production code: a source file outside test folders that is not a test, spec or `.d.ts`. */
export function isProductionSource(path: string): boolean {
  if (fileRole(path) !== 'source') return false;
  let from = 0;
  for (let slash = path.indexOf('/'); slash >= 0; slash = path.indexOf('/', from)) {
    if (isTestFolder(path.slice(from, slash))) return false;
    from = slash + 1;
  }
  return !isTestFileName(path.slice(from));
}

/** Manifests first, then sources, each sorted by path: a file cap drops sources before manifests. */
export function scanOrder<T>(items: T[], pathOf: (item: T) => string): T[] {
  const rank = (item: T): number => (fileRole(pathOf(item)) === 'manifest' ? 0 : 1);
  return [...items].sort((a, b) => rank(a) - rank(b) || byText(pathOf(a), pathOf(b)));
}

const SCHEMA_FILE = /\.(?:prisma|sql)$/i;

/** A `.prisma` or `.sql` file outside test folders: the data model files `readRepo` does not read. */
export const isSchemaFile = (path: string): boolean => SCHEMA_FILE.test(path) && isProductionSource(path.replace(SCHEMA_FILE, '.ts'));

async function listFiles(root: string, rel: string, keep: (path: string) => boolean, out: string[]): Promise<void> {
  const entries = await readdir(rel ? join(root, rel) : root, { withFileTypes: true });
  const dotnet = entries.some((e) => e.isFile() && DOTNET_PROJECT.test(e.name));
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const path = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name) && !(dotnet && DOTNET_OUTPUT.has(entry.name))) await listFiles(root, path, keep, out);
    } else if (entry.isFile() && keep(path)) {
      out.push(path);
    }
  }
}

/** POSIX paths (sorted) of the files under `dir` that `keep` accepts, skipping hidden, dependency and build folders. */
export async function listRepoFiles(dir: string, keep: (path: string) => boolean): Promise<string[]> {
  const paths: string[] = [];
  await listFiles(dir, '', keep, paths);
  return paths.sort(byText);
}

/** The text of `dir/path`, or undefined when it is larger than `maxBytes` or binary. */
export async function readTextFile(dir: string, path: string, maxBytes = MAX_BYTES): Promise<string | undefined> {
  const abs = join(dir, path);
  if ((await stat(abs)).size > maxBytes) return undefined;
  const bytes = await readFile(abs);
  return bytes.subarray(0, BINARY_PROBE).includes(0) ? undefined : bytes.toString('utf8');
}

/** Reads the files `discover` cares about, with POSIX paths sorted. `truncated` is true when `maxFiles` cut the list. */
export async function readRepo(dir: string, opts: { maxFiles?: number } = {}): Promise<{ files: SourceFile[]; truncated: boolean }> {
  const max = opts.maxFiles ?? DEFAULT_MAX_FILES;
  const ordered = scanOrder(await listRepoFiles(dir, (path) => fileRole(path) !== undefined), (p) => p);
  const files: SourceFile[] = [];
  let next = 0;
  while (next < ordered.length && files.length < max) {
    // Never more than the files still wanted, so the cut falls where one-by-one reading puts it.
    const batch = ordered.slice(next, next + Math.min(PARALLEL_READS, max - files.length));
    const contents = await Promise.all(batch.map((path) => readTextFile(dir, path)));
    batch.forEach((path, i) => {
      const content = contents[i];
      if (content !== undefined) files.push({ path, content });
    });
    next += batch.length;
  }
  return { files: files.sort((a, b) => byText(a.path, b.path)), truncated: next < ordered.length };
}
