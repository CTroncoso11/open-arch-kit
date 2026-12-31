import { execFile } from 'node:child_process';
import { watch as watchFs } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Queue from 'effect/Queue';
import * as Schedule from 'effect/Schedule';
import { LEGACY_PRODUCT, PRODUCT, productPath } from '../brand.js';
import { classDiagrams, readClasses } from '../discover/classes.js';
import { erDiagramOfFiles, readSchemaFiles } from '../discover/er.js';
import { discoverFiles, readRepo } from '../discover/index.js';
import { isRecord } from '../discover/model.js';
import { attempt, isTransient, messageOf, outsideFailure, type OutsideFailure } from '../effects.js';
import { convertTexts } from '../i18n/convert.js';
import { HttpSink } from './http-sink.js';
import { generatedSpec, isUnreadable, merge, type Generated } from './merge.js';
import { changeCount, PROPOSAL_KEY, proposalOf, sourceJson, type ProposalSource } from './proposal.js';
import type { JsonObject } from '../sync/json-yjs.js';
import type { DocSink, RemoteDoc } from './sink.js';

const run = promisify(execFile);
const LINK_FILE = 'link.json';
const LINK_COLOR = '#2f6db5';
const DEBOUNCE_MS = 1500;
const HEAD_POLL_MS = 2000;
/** With `watch`: the waits between tries while the server or the folder is not there grow from one to the other. */
const FIRST_RETRY_MS = 1000;
const LAST_RETRY_MS = 60_000;
const IGNORED = new Set(['node_modules', 'dist', '.git', `.${PRODUCT}`, `.${LEGACY_PRODUCT}`]);
/** Added to the title of a class or data document whose module or data model the code no longer has. */
const OBSOLETE_SUFFIX = ' · obsoleto';

/** The documents of a repository: architecture, classes (one per module if large) and data model. */
export const LINK_KINDS = ['arch', 'classes', 'er'] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

export interface LinkOptions {
  repo: string;
  /** Server origin, e.g. http://localhost:4900. */
  to: string;
  token?: string;
  /** Keeps running: updates again when files or the Git commit change, until `signal` aborts. */
  watch?: boolean;
  /**
   * Existing documents are not changed: the merged result goes to `meta.proposal` for people to apply or discard in the
   * panel. Default: true with `watch`, false without.
   */
  propose?: boolean;
  only?: LinkKind;
  /** Above this many classes there is one class document per module (default of the class extractor). */
  maxClasses?: number;
  /** How many files of the repository to read at most (default of `readRepo`). */
  maxFiles?: number;
  /** Name shown to the other participants; default "Conector · <repo>". */
  name?: string;
  sink?: DocSink;
  log?: (line: string) => void;
  signal?: AbortSignal;
  debounceMs?: number;
  pollMs?: number;
  /** First wait before trying again with `watch`; it doubles up to a minute. */
  retryMs?: number;
}

export interface LinkedDoc {
  key: string;
  id: string;
  title: string;
  created: boolean;
  /** With `propose`: how many changes the proposal written to the document holds (0: nothing to propose). */
  proposed?: number;
  /** It has a mistake and cannot be read: nothing in it changed. */
  unreadable?: boolean;
}

export interface LinkResult {
  repo: string;
  commit?: string;
  docs: LinkedDoc[];
  /** Class or data documents this pass marked obsolete: their module or data model is gone from the code. */
  obsolete: LinkedDoc[];
  /** Spanish summary, one line per document. */
  summary: string;
  /** Passes done (more than one with `watch`). */
  runs: number;
}

/** `<repo>/.open-arch-kit/link.json` (or the older `.diagram-kit/` while only that exists): document ids by server and by diagram key. */
interface LinkFile {
  version: 1;
  servers: Record<string, Record<string, string>>;
}

interface Target {
  key: string;
  title: string;
  generated: Generated;
}

const linkPath = (repo: string): string => join(productPath(repo), LINK_FILE);

const isStringRecord = (v: unknown): v is Record<string, string> => isRecord(v) && Object.values(v).every((x) => typeof x === 'string');

async function loadLinks(repo: string): Promise<LinkFile> {
  const empty: LinkFile = { version: 1, servers: {} };
  const text = await readFile(linkPath(repo), 'utf8').catch(() => undefined);
  if (text === undefined) return empty;
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed) || !isRecord(parsed.servers)) return empty;
  const servers = Object.fromEntries(Object.entries(parsed.servers).filter((e): e is [string, Record<string, string>] => isStringRecord(e[1])));
  return { version: 1, servers };
}

async function saveLinks(repo: string, links: LinkFile): Promise<void> {
  const file = linkPath(repo);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(links, null, 2)}\n`);
}

/** HEAD's commit, or undefined outside Git. */
export async function gitCommit(repo: string): Promise<string | undefined> {
  try {
    const { stdout } = await run('git', ['rev-parse', 'HEAD'], { cwd: repo, timeout: 5000, windowsHide: true });
    return stdout.trim() || undefined;
  } catch {
    return undefined;
  }
}

/** HEAD and the ref it points to, read from files: cheap enough to poll. */
async function headState(repo: string): Promise<string> {
  const git = join(repo, '.git');
  const head = await readFile(join(git, 'HEAD'), 'utf8').catch(() => '');
  const ref = /^ref: (.+)$/m.exec(head)?.[1]?.trim();
  const target = ref ? await readFile(join(git, ref), 'utf8').catch(() => readFile(join(git, 'packed-refs'), 'utf8').catch(() => '')) : '';
  return `${head}\n${target}`;
}

const wants = (only: LinkKind | undefined, kind: LinkKind): boolean => only === undefined || only === kind;

interface Found {
  targets: Target[];
  /** Set when not all the code was read: what is missing may still exist. */
  warning?: string;
}

async function targetsOf(repo: string, name: string, { only, maxClasses, maxFiles }: LinkOptions, log: (line: string) => void): Promise<Found> {
  const read = await readRepo(repo, maxFiles === undefined ? {} : { maxFiles });
  const cut = read.truncated;
  const warning = cut ? convertTexts().scan.linkCut(read.files.length) : undefined;
  if (warning !== undefined) log(warning);
  const targets: Target[] = [];
  if (wants(only, 'arch')) {
    const discovery = { ...(await discoverFiles(read.files, { name })), truncated: cut };
    targets.push({ key: 'arch', title: `${name} · Arquitectura`, generated: { kind: 'arch', discovery } });
  }
  if (wants(only, 'classes')) {
    const diagrams = classDiagrams(await readClasses(read.files), { name, ...(maxClasses !== undefined && { maxClasses }) });
    if (diagrams.length === 0) log('No se encontraron clases, interfaces ni enums.');
    for (const d of diagrams) {
      targets.push({
        key: d.module === undefined ? 'classes' : `classes:${d.module}`,
        title: d.module === undefined ? `${name} · Clases` : `${name} · Clases · ${d.module}`,
        generated: { kind: 'classes', spec: d.spec, cut },
      });
    }
  }
  if (wants(only, 'er')) {
    const er = await erDiagramOfFiles([...read.files, ...(await readSchemaFiles(repo))], { name });
    for (const line of er?.warnings ?? []) log(line);
    if (er) targets.push({ key: 'er', title: `${name} · Datos`, generated: { kind: 'er', spec: er.spec, cut } });
    else if (only === 'er') log('No se encontró un modelo de datos (Prisma, TypeORM, MikroORM, Sequelize, Django o SQL).');
  }
  return { targets, ...(warning !== undefined && { warning }) };
}

/** Ids remembered in link.json, then a document with the same title, then a new one. */
function findDoc(target: Target, remembered: Record<string, string>, remote: RemoteDoc[]): string | undefined {
  const known = remembered[target.key];
  if (known !== undefined && remote.some((d) => d.id === known)) return known;
  return remote.find((d) => d.title === target.title)?.id;
}

const changes = (n: number): string => `${n} ${n === 1 ? 'cambio' : 'cambios'}`;

function docLine(d: LinkedDoc): string {
  const doc = `${d.title} (${d.id})`;
  if (d.created) return `Creado: ${doc}`;
  if (d.unreadable) return `No se cambió: ${doc} · tiene un error y no se puede leer. Ábrelo y corrígelo.`;
  if (d.proposed === undefined) return `Actualizado: ${doc}`;
  return d.proposed > 0 ? `Propuesta: ${doc} · ${changes(d.proposed)}` : `Sin cambios: ${doc}`;
}
const obsoleteLine = (d: LinkedDoc): string => `Obsoleto: ${d.title} (${d.id})`;
const kindOf = (key: string): LinkKind | undefined => LINK_KINDS.find((k) => k === key.split(':')[0]);
/** Documents that may stop being produced: per-module classes, and the data model. */
const MAY_VANISH = new Set<LinkKind>(['classes', 'er']);

/** A document marked obsolete gets its title back when its module returns; true when it did. */
async function revive(sink: DocSink, id: string, target: Target, remote: RemoteDoc[]): Promise<boolean> {
  if (remote.find((d) => d.id === id)?.title !== `${target.title}${OBSOLETE_SUFFIX}`) return false;
  await sink.rename(id, target.title);
  return true;
}

/**
 * Class and data documents this server had for the repository that this pass (of `only`) no longer produces: they are
 * kept (they may hold work done by hand) but marked, with OBSOLETE_SUFFIX in the title and `meta.obsolete = true`.
 */
async function markObsolete(sink: DocSink, targets: Target[], remembered: Record<string, string>, remote: RemoteDoc[], only: LinkKind | undefined): Promise<LinkedDoc[]> {
  const produced = new Set(targets.map((t) => t.key));
  const marked: LinkedDoc[] = [];
  for (const [key, id] of Object.entries(remembered)) {
    const doc = remote.find((d) => d.id === id);
    const kind = kindOf(key);
    if (kind === undefined || !MAY_VANISH.has(kind) || !wants(only, kind) || produced.has(key) || !doc || doc.title.endsWith(OBSOLETE_SUFFIX)) continue;
    const title = `${doc.title}${OBSOLETE_SUFFIX}`;
    await sink.rename(id, title);
    await sink.apply(id, (current) => current, { obsolete: true });
    marked.push({ key, id, title, created: false });
  }
  return marked;
}

/** Writes the merged result as the document's proposal (replacing an older one) and returns how many changes it holds. */
async function proposeTo(sink: DocSink, id: string, mergeInto: (current: JsonObject) => JsonObject, source: ProposalSource, revived: boolean): Promise<number> {
  let count = 0;
  await sink.updateMeta(id, (current) => {
    const { summary, meta } = proposalOf(current, mergeInto(current), source);
    count = changeCount(summary);
    return { [PROPOSAL_KEY]: meta, ...(revived && { obsolete: false }) };
  });
  return count;
}

async function linkOnce(repo: string, name: string, opts: LinkOptions, sink: DocSink, log: (line: string) => void): Promise<Omit<LinkResult, 'runs'>> {
  const [{ targets, warning }, commit, links, remote] = await Promise.all([targetsOf(repo, name, opts, log), gitCommit(repo), loadLinks(repo), sink.list()]);
  const remembered = { ...links.servers[opts.to] };
  const remember = (): Promise<void> => saveLinks(repo, { version: 1, servers: { ...links.servers, [opts.to]: remembered } });
  const source: ProposalSource = { repo: name, ...(commit !== undefined && { commit }), at: new Date().toISOString() };
  const propose = opts.propose ?? opts.watch === true;
  const docs: LinkedDoc[] = [];
  for (const target of targets) {
    const found = findDoc(target, remembered, remote);
    const id = found ?? (await sink.create(target.title, 'json', generatedSpec(target.generated)));
    if (found === undefined) {
      remembered[target.key] = id;
      await remember();
    }
    const revived = found !== undefined && (await revive(sink, id, target, remote));
    let unreadable: true | undefined;
    const mergeInto = (current: JsonObject): JsonObject => {
      unreadable = isUnreadable(current, target.generated) || undefined;
      return merge(current, target.generated);
    };
    const proposed = found !== undefined && propose ? await proposeTo(sink, id, mergeInto, source, revived) : undefined;
    if (proposed === undefined) await sink.apply(id, mergeInto, { source: sourceJson(source), [PROPOSAL_KEY]: null, ...(revived && { obsolete: false }) });
    remembered[target.key] = id;
    const doc: LinkedDoc = { key: target.key, id, title: target.title, created: found === undefined, ...(proposed !== undefined && { proposed }), ...(unreadable && { unreadable }) };
    docs.push(doc);
    log(docLine(doc));
  }
  const obsolete = warning === undefined ? await markObsolete(sink, targets, remembered, remote, opts.only) : [];
  for (const doc of obsolete) log(obsoleteLine(doc));
  await remember();
  const summary = [`${name}${commit !== undefined ? ` @ ${commit.slice(0, 7)}` : ''} → ${opts.to}`, ...docs.map(docLine), ...obsolete.map(obsoleteLine), ...(warning === undefined ? [] : [warning])].join('\n');
  return { repo: name, ...(commit !== undefined && { commit }), docs, obsolete, summary };
}

const ignored = (file: string | null): boolean => file === null || file.split(/[\\/]/).some((part) => IGNORED.has(part));

type Changes = Queue.Queue<void>;

/** Tries again for as long as it takes: twice the wait each time, up to a minute. */
const untilItWorks = ({ retryMs = FIRST_RETRY_MS }: LinkOptions): Schedule.Schedule<unknown> =>
  Schedule.exponential(retryMs).pipe(Schedule.modifyDelay(({ duration }) => Effect.succeed(Duration.min(duration, Duration.millis(LAST_RETRY_MS)))));

/** Tells `changes` about the files that change; fails when the system stops watching them. */
const watchFiles = (repo: string, changes: Changes): Effect.Effect<never, OutsideFailure> =>
  Effect.callback<never, OutsideFailure>((resume) => {
    const stopped = (e: unknown): void => resume(Effect.fail(outsideFailure(e)));
    try {
      const watcher = watchFs(repo, { recursive: true }, (_event, file) => {
        if (!ignored(file)) Queue.offerUnsafe(changes, undefined);
      });
      watcher.on('error', stopped);
      return Effect.sync(() => watcher.close());
    } catch (e) {
      return stopped(e);
    }
  });

/** Tells `changes` when the commit of the repository changes. */
const watchCommit = (repo: string, changes: Changes, pollMs: number): Effect.Effect<never> =>
  Effect.gen(function* () {
    let head = yield* Effect.promise(() => headState(repo));
    for (;;) {
      yield* Effect.sleep(pollMs);
      const now = yield* Effect.promise(() => headState(repo));
      if (now !== head) yield* Queue.offer(changes, undefined);
      head = now;
    }
  });

/** Ends once there was a change and then `quietMs` without another. */
const settled = (changes: Changes, quietMs: number): Effect.Effect<void> =>
  Effect.gen(function* () {
    yield* Queue.take(changes);
    while (Option.isSome(yield* Queue.take(changes).pipe(Effect.timeoutOption(quietMs))));
  });

const aborted = (signal: AbortSignal | undefined): Effect.Effect<void> =>
  Effect.callback<void>((resume) => {
    const stop = (): void => resume(Effect.void);
    if (signal?.aborted) return stop();
    signal?.addEventListener('abort', stop, { once: true });
    return Effect.sync(() => signal?.removeEventListener('abort', stop));
  });

/**
 * Runs `pass` after each change of the repository until `signal` aborts. The pass under way then ends first, and changes
 * made during a pass start another. A pass that fails for a reason that may go away is tried again without a new change.
 */
const keepLinked = (repo: string, opts: LinkOptions, pass: () => Promise<void>, log: (line: string) => void): Effect.Effect<void> =>
  Effect.gen(function* () {
    const changes = yield* Queue.sliding<void>(1);
    const watching = watchFiles(repo, changes).pipe(
      Effect.tapError((e) => Effect.sync(() => log(`Aviso: dejé de ver los cambios de archivos (${e.message}); lo intento de nuevo.`))),
      Effect.retry(untilItWorks(opts)),
      Effect.orDie,
    );
    const update = Effect.uninterruptible(attempt(pass)).pipe(
      Effect.tapError((e) => Effect.sync(() => log(`Error al actualizar: ${messageOf(e)}${isTransient(e) ? ' Lo intento de nuevo en un momento.' : ''}`))),
      Effect.retry(untilItWorks(opts).pipe(Schedule.setInputType<OutsideFailure>(), Schedule.while(({ input }) => isTransient(input)))),
      Effect.ignore,
    );
    const updating = settled(changes, opts.debounceMs ?? DEBOUNCE_MS).pipe(Effect.andThen(update), Effect.forever);
    const working = Effect.all([watching, watchCommit(repo, changes, opts.pollMs ?? HEAD_POLL_MS), updating], { concurrency: 'unbounded', discard: true });
    yield* Effect.raceFirst(working, aborted(opts.signal));
  });

/**
 * Maps the repository (architecture with `discover`, classes with the class extractor, data model with the ER
 * extractor) and creates or updates its
 * documents on the server, keeping what people changed by hand. With `watch` it keeps going until `signal` aborts and
 * resolves with the last pass.
 */
export async function runLink(opts: LinkOptions): Promise<LinkResult> {
  const repo = resolve(opts.repo);
  const name = basename(repo);
  const log = opts.log ?? ((line: string) => console.error(line));
  const sink = opts.sink ?? new HttpSink({ url: opts.to, token: opts.token, user: { id: 'link', name: opts.name ?? `Conector · ${name}`, color: LINK_COLOR }, log });
  let runs = 1;
  const update = (): Promise<Omit<LinkResult, 'runs'>> => linkOnce(repo, name, opts, sink, log);
  const linking = Effect.gen(function* () {
    let last = yield* attempt(update);
    if (!opts.watch) return { ...last, runs };
    log(`Vigilando ${repo}. ${(opts.propose ?? true) ? 'Los cambios quedan como propuestas en el panel.' : 'Los cambios se suben solos.'}`);
    const pass = async (): Promise<void> => {
      last = await update();
      runs++;
    };
    yield* keepLinked(repo, opts, pass, log);
    return { ...last, runs };
  });
  return Effect.runPromise(opts.sink ? linking : linking.pipe(Effect.ensuring(Effect.promise(() => sink.close()))));
}
