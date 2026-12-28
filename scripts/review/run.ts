import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { ROOT } from '../browser-lab.js';
import { repeatCommand, reviewWith, type Fault, type ReviewCheck, type ReviewEvent, type ReviewOptions } from './lib.js';
import { faultText, isRight, reportMarkdown, tableText, type CheckResult, type Outcome, type ReviewRun } from './report.js';

const SELF = fileURLToPath(import.meta.url);
const HERE = join(ROOT, 'scripts', 'review');
const OUT = join(ROOT, 'out', 'review');
export const CHECKS = ['hostile', 'old-files', 'private', 'together', 'real-use', 'assistant'] as const;

const AT_ONCE = 2;
/** `work` is for the cases, and a check that still runs after `kill` is stopped. */
interface Limits {
  work: number;
  kill: number;
}

const LIMITS: Record<'usual' | 'long', Limits> = { usual: { work: 55_000, kill: 80_000 }, long: { work: 300_000, kill: 360_000 } };
/** The checks with a browser: on a busy computer they need more, and `real-use` builds the editor when the code changed. */
const SLOWER: Limits = { work: 90_000, kill: 120_000 };
const WITH_BROWSER: ReadonlySet<string> = new Set(['private', 'real-use', 'assistant']);
const limitsOf = (name: string, isLong: boolean): Limits => (isLong ? LIMITS.long : WITH_BROWSER.has(name) ? SLOWER : LIMITS.usual);
const OUTPUT_MAX = 2000;

export interface RunOptions {
  names: readonly string[];
  seed: number;
  isLong?: boolean;
  /** `group:index`, to run only that case. */
  only?: string;
  /** Where the files of the checks are. */
  folder?: string;
  out?: string;
  limits?: Limits;
  onResult?(result: CheckResult): void;
}

type ChildEvent = ReviewEvent | { type: 'end' };
type ChildOptions = Omit<ReviewOptions, 'say'> & { file: string };

/* ---------- in the process of a check ---------- */

async function reviewHere({ file, ...options }: ChildOptions): Promise<void> {
  const say = (event: ChildEvent): void => void process.send?.(event);
  process.once('disconnect', () => process.exit(1));
  const { check } = (await import(pathToFileURL(file).href)) as { check?: ReviewCheck };
  if (!check) throw new Error(`${relative(ROOT, file)} does not export check.`);
  await reviewWith(check, { ...options, say });
  /** The runner ends this process, and with it all that the check left open. */
  say({ type: 'end' });
}

/* ---------- in the runner ---------- */

const running = new Set<ChildProcess>();

async function endTree(child: ChildProcess): Promise<void> {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
  const gone = new Promise<void>((resolve) => child.once('exit', () => resolve()));
  if (process.platform === 'win32') await promisify(execFile)('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }).catch(() => child.kill('SIGKILL'));
  else process.kill(-child.pid, 'SIGKILL');
  await gone;
}

const clean = (dir: string): void => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });

async function runCheck(name: string, options: Required<Pick<RunOptions, 'seed' | 'isLong' | 'folder' | 'out' | 'limits'>> & Pick<RunOptions, 'only'>): Promise<CheckResult> {
  const { seed, isLong, only, folder, out, limits } = options;
  const started = performance.now();
  const dir = join(out, name);
  const temporary = join(dir, 'tmp');
  clean(dir);
  mkdirSync(temporary, { recursive: true });

  const faults = new Map<string, Fault>();
  const notes: string[] = [];
  let about = '';
  let cases = 0;
  let lastCase: string | undefined;
  let output = '';
  const addFault = (fault: Fault): void => void faults.set(`${fault.what}\0${fault.input ?? ''}`, fault);

  const asked: ChildOptions = { name, seed, isLong, dir, ms: limits.work, file: join(folder, `${name}.ts`), ...(only === undefined ? {} : { only }) };
  const child = spawn(process.execPath, ['--import', 'tsx', SELF, '--child', JSON.stringify(asked)], {
    cwd: ROOT,
    detached: process.platform !== 'win32',
    env: { ...process.env, TMP: temporary, TEMP: temporary, TMPDIR: temporary },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    windowsHide: true,
  });
  running.add(child);
  const keep = (chunk: Buffer): void => void (output = (output + chunk.toString()).slice(-OUTPUT_MAX));
  child.stdout?.on('data', keep);
  child.stderr?.on('data', keep);

  const ending = await new Promise<'end' | 'late' | 'exit'>((resolve) => {
    const timer = setTimeout(() => resolve('late'), limits.kill);
    const finish = (how: 'end' | 'exit') => (): void => {
      clearTimeout(timer);
      resolve(how);
    };
    child.once('error', finish('exit'));
    child.once('close', finish('exit'));
    child.on('message', (event: ChildEvent) => {
      if (event.type === 'end') finish('end')();
      else if (event.type === 'about') about = event.about;
      else if (event.type === 'case') lastCase = event.id;
      else if (event.type === 'count') cases += event.cases;
      else if (event.type === 'fault') addFault(event.fault);
      else notes.push(event.text);
    });
  });
  await endTree(child);
  running.delete(child);
  clean(temporary);

  const at = lastCase ?? only;
  const repeat = repeatCommand(name, { seed, isLong, ...(at === undefined ? {} : { only: at }) });
  const where = at === undefined ? 'before its first case' : `in the case ${at}`;
  if (ending === 'late') addFault({ what: 'the check does not end', expected: `an end in ${limits.kill / 1000} s`, got: `it was stopped ${where}`, times: 1, repeat });
  if (ending === 'exit') addFault({ what: 'the check breaks', expected: 'it runs to its end', got: `it ended with ${child.exitCode ?? child.signalCode ?? 'an error'} ${where}\n${output.trim()}`, times: 1, repeat });
  const outcome: Outcome = ending === 'late' ? 'hangs' : ending === 'exit' ? 'breaks' : faults.size > 0 ? 'faults' : cases === 0 ? 'no cases' : 'ok';
  return { name, about, cases, ms: performance.now() - started, outcome, faults: [...faults.values()], notes };
}

/** Runs the checks, each in its own process and two at the same time, and writes `report.md`. */
export async function runChecks({ names, seed, isLong = false, only, folder = HERE, out = OUT, limits, onResult }: RunOptions): Promise<ReviewRun> {
  const started = performance.now();
  const results: (CheckResult | undefined)[] = names.map(() => undefined);
  let next = 0;
  const work = async (): Promise<void> => {
    for (let i = next++; i < names.length; i = next++) {
      const name = names[i] ?? '';
      const result = await runCheck(name, { seed, isLong, folder, out, limits: limits ?? limitsOf(name, isLong), ...(only === undefined ? {} : { only }) });
      results[i] = result;
      onResult?.(result);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  const run: ReviewRun = { seed, isLong, ms: performance.now() - started, results: results.filter((result) => result !== undefined) };
  writeFileSync(join(out, 'report.md'), reportMarkdown(run));
  return run;
}

/* ---------- the command ---------- */

const USAGE = `npm run review -- [${CHECKS.join('|')}…] [--seed n] [--long] [--case group:index]\nnpm run review -- old-files --accept [--head]`;

interface Asked extends Pick<RunOptions, 'names' | 'seed' | 'isLong' | 'only'> {
  /** Write a new reference of the old files, from the tree or from the last commit. */
  accept?: 'tree' | 'head';
}

/** Two runs in one folder take the files of each other away. */
function takeFolder(): void {
  const path = join(OUT, 'run.pid');
  mkdirSync(OUT, { recursive: true });
  const other = existsSync(path) ? Number(readFileSync(path, 'utf8')) : 0;
  if (other > 0 && isRunning(other)) throw new Error(`Another review runs now (process ${other}). Wait for its end.`);
  writeFileSync(path, String(process.pid));
  process.once('exit', () => rmSync(path, { force: true }));
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function askedFor(args: readonly string[]): Asked {
  const { positionals, values } = parseArgs({ args: [...args], allowPositionals: true, options: { seed: { type: 'string', default: '1' }, long: { type: 'boolean', default: false }, case: { type: 'string' }, accept: { type: 'boolean', default: false }, head: { type: 'boolean', default: false } } });
  const unknown = positionals.find((name) => !CHECKS.some((known) => known === name));
  if (unknown !== undefined) throw new Error(`There is no check ${unknown}.`);
  if (!/^\d{1,9}$/.test(values.seed)) throw new Error('--seed is a whole number.');
  if (values.case !== undefined && (positionals.length !== 1 || !/:\d+$/.test(values.case))) throw new Error('--case is group:index, with the name of one check.');
  if (values.accept && positionals.join() !== 'old-files') throw new Error('--accept is only for old-files.');
  if (values.head && !values.accept) throw new Error('--head goes with --accept.');
  return { ...(values.accept ? { accept: values.head ? 'head' : 'tree' } : {}), names: positionals.length > 0 ? [...new Set(positionals)] : CHECKS, seed: Number(values.seed), isLong: values.long, ...(values.case === undefined ? {} : { only: values.case }) };
}

async function main(args: readonly string[]): Promise<number> {
  let asked: Asked;
  try {
    asked = askedFor(args);
    takeFolder();
  } catch (error) {
    console.error(`${error instanceof Error ? error.message : String(error)}\n${USAGE}`);
    return 2;
  }
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => void Promise.all([...running].map(endTree)).then(() => process.exit(130)));
  if (asked.accept) {
    const { accept } = await import('./old-files.js');
    await accept(asked.accept === 'head');
    return 0;
  }
  console.log(`Seed ${asked.seed}`);
  const run = await runChecks({ ...asked, onResult: ({ name, ms }) => console.log(`${name} ended in ${(ms / 1000).toFixed(1)} s`) });
  for (const { name, faults, notes } of run.results) {
    for (const fault of faults) console.log(`\n${faultText(name, fault)}`);
    for (const note of notes) console.log(`\nNOTE ${name}: ${note}`);
  }
  console.log(`\n${tableText(run.results)}\n\n${relative(ROOT, join(OUT, 'report.md')).replaceAll('\\', '/')}`);
  return isRight(run.results) ? 0 : 1;
}

const [mode, asked] = process.argv.slice(2);
if (process.argv[1] !== undefined && pathToFileURL(process.argv[1]).href === import.meta.url) {
  if (mode === '--child' && asked !== undefined) await reviewHere(JSON.parse(asked) as ChildOptions);
  else process.exitCode = await main(process.argv.slice(2));
}
