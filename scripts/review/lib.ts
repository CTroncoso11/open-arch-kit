import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { join, relative } from 'node:path';
import type { Browser, BrowserType } from 'playwright';
import type { Json } from 'oak-format/engine/model/model.js';
import { checkDiagram } from 'oak-format/engine/read-diagram.js';
import { closeServer, ROOT, startServer, type LabServerOptions } from '../browser-lab.js';
import { randomOf, type Random } from './seed.js';

/* What the checks of `npm run review` share. A check is a file `scripts/review/<name>.ts` that exports `check: ReviewCheck`. */

export * from './seed.js';

export interface ReviewCheck {
  name: string;
  /** What it looks for, in one line. */
  about: string;
  run(review: Review): Promise<void>;
}

/** What is wrong with an input. The same `what` is the same fault, so names and numbers of the input go in the other two. */
export interface Mismatch {
  what: string;
  expected: string;
  got: string;
}

export interface Fault extends Mismatch {
  /** Path of the smallest input from the root of the repo. */
  input?: string;
  /** Number of cases that have it. */
  times: number;
  repeat: string;
}

/** A group of cases that go through the same test. An input is JSON, so it can be made smaller, saved and read again. */
export interface CaseGroup<T extends Json> {
  name: string;
  /** How many cases there are, and how many with `--long`. */
  usual: number;
  long: number;
  make(random: Random, index: number): T;
  test(input: T): Mismatch | undefined | Promise<Mismatch | undefined>;
  /** What a smaller input must still be, `isRightDocument` for one: `test` gets inputs with parts taken away. */
  accepts?(input: T): boolean;
  /** No when a smaller input cannot say anything: it is then saved as it is. */
  canShrink?: boolean;
  /** Ending of the saved file: `.json`, or `.oak` for a text, when it is not there. */
  ending?: string;
}

export interface Review {
  seed: number;
  isLong: boolean;
  /** Folder of this check, empty when it starts: `out/review/<name>`. */
  dir: string;
  /** For what is not a case of a group; the groups have their own numbers. */
  random: Random;
  /** Tests every case. A test that throws or does not end is a fault. */
  each<T extends Json>(group: CaseGroup<T>): Promise<void>;
  /** For what does not fit in a group: count each case, and tell the faults with the input that shows them. `case` is `group:index`, for the command that repeats it. */
  count(cases?: number): void;
  fault(mismatch: Mismatch, input?: Json, options?: { ending?: string; case?: string }): void;
  /** A line of the report that is not a fault. */
  note(text: string): void;
  /** Milliseconds until a check has to stop asking for more; the runner kills it some seconds later. */
  timeLeft(): number;
  /** Runs at the end, the last one first, also after an error. */
  onClose(close: () => unknown): void;
}

export interface SavedCase {
  name: string;
  text: string;
}

const CASES = join(ROOT, 'scripts', 'review', 'cases');

/** The small cases of `scripts/review/cases/<folder>`, by name. */
export function savedCases(folder: string): SavedCase[] {
  const dir = join(CASES, folder);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).sort().map((name) => ({ name, text: readFileSync(join(dir, name), 'utf8') }));
}

/** The part of a group that says to go through a list, whole each time. */
export const casesFrom = <T extends Json>(list: readonly T[]): Pick<CaseGroup<T>, 'usual' | 'long' | 'make'> => ({
  usual: list.length,
  long: list.length,
  make: (_, index) => {
    const item = list[index];
    if (item === undefined) throw new Error(`There is no case ${index}: the list has ${list.length}.`);
    return item;
  },
});

/** Whether the strict check of the product takes a document. */
export function isRightDocument(doc: unknown): boolean {
  try {
    checkDiagram(doc);
    return true;
  } catch {
    return false;
  }
}

/* ---------- smaller inputs ---------- */

function* smallerList<T>(items: readonly T[]): Generator<T[]> {
  for (let size = items.length; size >= 1; size = Math.floor(size / 2)) {
    for (let at = 0; at < items.length; at += size) yield [...items.slice(0, at), ...items.slice(at + size)];
  }
}

function* smallerText(text: string): Generator<string> {
  const lines = text.split('\n');
  if (lines.length > 1) for (const fewer of smallerList(lines)) yield fewer.join('\n');
  for (const fewer of smallerList([...text])) yield fewer.join('');
}

/** Simpler values than `value`, those that take away the most first. */
export function* smallerThan(value: Json): Generator<Json> {
  if (typeof value === 'string') yield* smallerText(value);
  else if (typeof value === 'number' && value !== 0) yield 0;
  else if (Array.isArray(value)) {
    yield* smallerList(value);
    for (const [i, item] of value.entries()) for (const next of smallerThan(item)) yield value.with(i, next);
  } else if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value);
    for (const fewer of smallerList(entries)) yield Object.fromEntries(fewer);
    for (const [i, [key, item]] of entries.entries()) for (const next of smallerThan(item)) yield Object.fromEntries(entries.with(i, [key, next]));
  }
}

export interface ShrinkLimits {
  tries: number;
  ms: number;
}

/** The smallest input it finds that still fails. `T` is what `fails` takes: it says no to what is not one. */
export async function shrink<T extends Json>(input: T, fails: (input: T) => boolean | Promise<boolean>, { tries, ms }: ShrinkLimits = { tries: 2000, ms: 5000 }): Promise<T> {
  const end = performance.now() + ms;
  let best = input;
  let left = tries;
  for (let found = true; found; ) {
    found = false;
    for (const next of smallerThan(best)) {
      if (left-- <= 0 || performance.now() > end) return best;
      if (!(await fails(next as T))) continue;
      best = next as T;
      found = true;
      break;
    }
  }
  return best;
}

/* ---------- one review ---------- */

/** What a check says while it runs; the runner hears it from another process. */
export type ReviewEvent = { type: 'about'; about: string } | { type: 'case'; id: string } | { type: 'count'; cases: number } | { type: 'fault'; fault: Fault } | { type: 'note'; text: string };

export interface ReviewOptions {
  name: string;
  seed: number;
  isLong: boolean;
  /** `group:index`, to run only that case. */
  only?: string;
  dir: string;
  /** Milliseconds for the cases. */
  ms: number;
  caseMs?: number;
  say(event: ReviewEvent): void;
}

const CASE_MS = 20_000;
/** Different inputs of the same fault that are told. */
const EXAMPLES_MAX = 2;

/** Where it broke tells one error from another; the message has names of the input. */
function thrown(error: unknown): Mismatch {
  const { name, message, stack } = error instanceof Error ? error : new Error(String(error));
  const frame = stack?.split('\n').find((line) => /^\s+at /.test(line) && !line.includes('node:'));
  const place = /([^\\/()\s]+:\d+:\d+)\)?$/.exec(frame ?? '')?.[1];
  return { what: `throws ${name}${place ? ` at ${place}` : ''}`, expected: 'no error', got: `${message}${frame ? `\n${frame.trim()}` : ''}` };
}

async function withLimit<T>(ms: number, work: () => T | Promise<T>): Promise<T | 'late'> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<'late'>((resolve) => (timer = setTimeout(() => resolve('late'), ms)));
  try {
    return await Promise.race([work(), late]);
  } finally {
    clearTimeout(timer);
  }
}

const slug = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'fault';

export const repeatCommand = (name: string, { seed, isLong, only }: Pick<ReviewOptions, 'seed' | 'isLong' | 'only'>): string =>
  `npm run review -- ${name} --seed ${seed}${isLong ? ' --long' : ''}${only === undefined ? '' : ` --case ${only}`}`;

interface Told {
  first: Fault;
  inputs: Set<string>;
}

/** Runs a check here, in this process, and says what it finds. */
export async function reviewWith(check: ReviewCheck, options: ReviewOptions): Promise<void> {
  const { seed, isLong, only, dir, ms, caseMs = CASE_MS, say } = options;
  const end = performance.now() + ms;
  const closing: (() => unknown)[] = [];
  const told = new Map<string, Told>();
  let saved = 0;
  mkdirSync(dir, { recursive: true });

  const timeLeft = (): number => Math.max(0, end - performance.now());

  function tell(mismatch: Mismatch, input: Json | undefined, ending: string | undefined, id?: string): void {
    const text = input === undefined ? undefined : typeof input === 'string' ? input : `${JSON.stringify(input, null, 2)}\n`;
    const before = told.get(mismatch.what);
    if (before && (text === undefined || before.inputs.has(text) || before.inputs.size >= EXAMPLES_MAX)) {
      before.first.times++;
      say({ type: 'fault', fault: before.first });
      return;
    }
    let file: string | undefined;
    if (text !== undefined) {
      const path = join(dir, `${String(++saved).padStart(2, '0')}-${slug(mismatch.what)}${ending ?? (typeof input === 'string' ? '.oak' : '.json')}`);
      writeFileSync(path, text);
      file = relative(ROOT, path).replaceAll('\\', '/');
    }
    const fault: Fault = { ...mismatch, ...(file === undefined ? {} : { input: file }), times: 1, repeat: repeatCommand(check.name, { seed, isLong, ...(id === undefined ? {} : { only: id }) }) };
    if (before && text !== undefined) before.inputs.add(text);
    else told.set(mismatch.what, { first: fault, inputs: new Set(text === undefined ? [] : [text]) });
    say({ type: 'fault', fault });
  }

  async function each<T extends Json>({ name, usual, long, make, test, accepts = () => true, canShrink = true, ending }: CaseGroup<T>): Promise<void> {
    const wanted = only === undefined ? undefined : /^(.*):(\d+)$/.exec(only);
    if (only !== undefined && wanted?.[1] !== name) return;
    const [from, to] = wanted ? [Number(wanted[2]), Number(wanted[2]) + 1] : [0, isLong ? long : usual];
    const problemOf = async (input: T, limit: number): Promise<Mismatch | undefined> => {
      try {
        const found = await withLimit(limit, () => test(input));
        return found === 'late' ? { what: `${name} does not end`, expected: `an answer in ${limit / 1000} s`, got: 'nothing' } : found;
      } catch (error) {
        return thrown(error);
      }
    };
    let index = from;
    for (; index < to && timeLeft() > 0; index++) {
      const id = `${name}:${index}`;
      say({ type: 'case', id });
      const input = make(randomOf(seed, id), index);
      const mismatch = await problemOf(input, caseMs);
      say({ type: 'count', cases: 1 });
      if (!mismatch) continue;
      const isLate = mismatch.what === `${name} does not end`;
      const isKnown = (told.get(mismatch.what)?.inputs.size ?? 0) >= EXAMPLES_MAX;
      if (!canShrink || isLate || isKnown) {
        tell(mismatch, input, ending, id);
        continue;
      }
      let last = mismatch;
      const small = await shrink(
        structuredClone(input),
        async (next) => {
          if (!accepts(next)) return false;
          const again = await problemOf(next, caseMs);
          if (again?.what !== mismatch.what) return false;
          last = again;
          return true;
        },
        { tries: 3000, ms: Math.min(5000, timeLeft() / 4) },
      );
      tell(last, small, ending, id);
    }
    if (index < to) say({ type: 'note', text: `${name}: the time ended after ${index} of ${to} cases` });
  }

  const review: Review = {
    seed,
    isLong,
    dir,
    random: randomOf(seed, check.name),
    each,
    count: (cases = 1) => say({ type: 'count', cases }),
    fault: (mismatch, input, options) => tell(mismatch, input, options?.ending, options?.case),
    note: (text) => say({ type: 'note', text }),
    timeLeft,
    onClose: (close) => void closing.push(close),
  };
  say({ type: 'about', about: check.about });
  try {
    await check.run(review);
  } finally {
    for (const close of closing.reverse()) await withLimit(5000, async () => close()).catch((error: unknown) => say({ type: 'note', text: `did not close: ${String(error)}` }));
  }
}

/* ---------- servers and browsers that close by themselves ---------- */

const portIn = (server: Server): number => {
  const address = server.address();
  if (typeof address !== 'object' || address === null) throw new Error('The server has no port.');
  return address.port;
};

/** A port that nobody uses now, for a program that wants to be told one. */
export async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const port = portIn(server);
  await closeServer(server);
  return port;
}

/** The server of `browser-lab.ts` on a free port; gives its address. */
export async function openServer(review: Review, options: Omit<LabServerOptions, 'port'>): Promise<string> {
  const server = await startServer({ ...options, port: 0 });
  review.onClose(() => closeServer(server));
  return `http://127.0.0.1:${portIn(server)}`;
}

export async function openBrowser(review: Review, type?: BrowserType): Promise<Browser> {
  const browser = await (type ?? (await import('playwright')).chromium).launch();
  review.onClose(() => browser.close());
  return browser;
}

/** The first place where two texts part, with what is around it: the `expected` and `got` of a mismatch. */
export function partOf(expected: string, got: string, around = 60): Pick<Mismatch, 'expected' | 'got'> {
  let at = 0;
  while (at < expected.length && expected[at] === got[at]) at++;
  const near = (text: string): string => `${JSON.stringify(text.slice(Math.max(0, at - around), at + around))} at ${at} of ${text.length}`;
  return { expected: near(expected), got: near(got) };
}

/** Until it is written: no case, so the runner fails it. */
export const notWritten = (name: string, about: string): ReviewCheck => ({ name, about, run: async (review) => review.note('not written') });
