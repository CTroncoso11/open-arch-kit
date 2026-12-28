import { fork, type ChildProcess } from 'node:child_process';
import { constants, setPriority } from 'node:os';
import { fileURLToPath } from 'node:url';
import type { McpConfig } from '../config.js';
import { memoryOf } from './memory.js';
import { Usage } from './usage.js';
import { DoneSchema, type Job, type Reply } from './wire.js';

export type Work = Omit<Job, 'id'>;

/** Why a request has no answer: there was no room for it, its account used all its time, it took too long or too much memory, its process ended, or its app was put out. */
export class NoAnswer extends Error {
  constructor(
    readonly why: 'busy' | 'spent' | 'slow' | 'heavy' | 'stopped' | 'out',
    /** When it is worth to ask again. */
    readonly retryMs = 10_000,
  ) {
    super(why);
  }
}

const CLOUD = fileURLToPath(new URL('../../', import.meta.url));
const WORKER = fileURLToPath(new URL('./worker.ts', import.meta.url));
/** What a process needs to start; never the address of the database nor the secrets of the server. */
const ENV = ['PATH', 'Path', 'HOME', 'USERPROFILE', 'SystemRoot', 'TEMP', 'TMP', 'TMPDIR', 'NODE_ENV', 'TZ'];
const MAX_WAITING = 60;
/** An agent that asks for many things at once has them all waiting; the line full, `hasRoom` takes from who has the most. */
const MAX_WAITING_EACH = 20;
/** What a process leaves in memory goes away with it. */
const MAX_JOBS = 300;
const WEIGH_MS = 200;
/** A process that got past this part of its memory does not work again: the next request would have only the rest. */
const REUSED_UNDER = 0.5;
/** The largest drawing that is allowed takes 6 s in a computer and about 20 s in the server; a usual request, less than one. */
const LONGEST_MS = 30_000;
/** The time of the processes that one account has in a minute: half of one of them, and tens of usual requests. */
const ACCOUNT_MS = 30_000;
/**
 * From here on an account is one of those that work much, and all of them together leave one process for the others. It is
 * also what one request may take when all the processes are held and somebody else waits.
 */
const MUCH_MS = 10_000;

/** The people who edit go first: the system gives a drawing the time that the server leaves. Not every system lets do it. */
export function yieldTo(pid: number | undefined, set: typeof setPriority = setPriority): void {
  if (pid === undefined) return;
  try {
    set(pid, constants.priority.PRIORITY_BELOW_NORMAL);
  } catch {
    return;
  }
}

export function startWorker(memoryMb: number): ChildProcess {
  const env = Object.fromEntries(ENV.flatMap((name) => (process.env[name] === undefined ? [] : [[name, process.env[name]]])));
  const isBun = process.versions.bun !== undefined;
  const child = fork(WORKER, [], { cwd: CLOUD, env, execArgv: isBun ? [] : [`--max-old-space-size=${memoryMb}`, '--import', 'tsx'], stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
  yieldTo(child.pid);
  return child;
}

interface Waiting {
  who: string;
  work: Work;
  out: AbortSignal | undefined;
  settle: (outcome: Reply | NoAnswer) => void;
}

interface Worker {
  child: ChildProcess;
  jobs: number;
  /** The most memory it was seen with. */
  peakMb: number;
  current?: { id: number; job: Waiting; since: number };
  timer?: NodeJS.Timeout;
}

/**
 * Processes that answer one request each at a time. With more than one, nobody takes them all, and neither do those who work much.
 * Among the requests that wait, the first one is of the account that used them least.
 */
export class WorkerPool {
  private readonly workers = new Set<Worker>();
  private readonly waiting: Waiting[] = [];
  private readonly usage = new Usage();
  /** The most that one request may take. */
  readonly longestMs: number;
  private lastId = 0;
  private relief: NodeJS.Timeout | undefined;
  private closed = false;

  constructor(
    private readonly config: McpConfig,
    private readonly start: (memoryMb: number) => ChildProcess = startWorker,
    private readonly weigh: (pid: number) => Promise<number | undefined> = memoryOf,
  ) {
    this.longestMs = Math.min(config.timeoutMs, LONGEST_MS);
  }

  /** `out` fires when the app may not go on: its request is dropped wherever it is. */
  run(who: string, work: Work, out?: AbortSignal): Promise<Reply> {
    if (out?.aborted) return Promise.reject(new NoAnswer('out'));
    if (this.usedBy(who) >= ACCOUNT_MS) return Promise.reject(this.spent(who));
    if (this.closed || this.waitingOf(who).length >= MAX_WAITING_EACH || !this.hasRoom(who)) return Promise.reject(new NoAnswer('busy'));
    return new Promise((ok, reject) => {
      const job: Waiting = {
        who,
        work,
        out,
        settle: (outcome) => {
          clearTimeout(late);
          out?.removeEventListener('abort', drop);
          if (outcome instanceof NoAnswer) reject(outcome);
          else ok(outcome);
        },
      };
      const drop = (): void => {
        const worker = [...this.workers].find(({ current }) => current?.job === job);
        if (worker) this.end(worker, 'out');
        else this.leave(job, new NoAnswer('out'));
      };
      const late = setTimeout(() => this.leave(job, new NoAnswer('busy')), this.config.waitMs);
      out?.addEventListener('abort', drop, { once: true });
      this.waiting.push(job);
      this.next();
    });
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.relief);
    for (const job of this.waiting.splice(0)) job.settle(new NoAnswer('stopped'));
    for (const worker of [...this.workers]) this.end(worker, 'stopped');
  }

  private next(): void {
    for (const job of this.waiting.filter(({ who }) => this.usedBy(who) >= ACCOUNT_MS)) this.leave(job, this.spent(job.who));
    const job = this.nextJob();
    if (!job) return;
    const worker = [...this.workers].find(({ current }) => current === undefined) ?? (this.workers.size < this.config.workers ? this.hire() : undefined);
    if (!worker) return this.relieve();
    this.waiting.splice(this.waiting.indexOf(job), 1);
    clearTimeout(worker.timer);
    const id = ++this.lastId;
    worker.current = { id, job, since: performance.now() };
    worker.jobs += 1;
    worker.timer = setTimeout(() => this.end(worker, 'slow'), this.longestMs);
    worker.child.send({ id, ...job.work } satisfies Job, (err) => err && this.end(worker, 'stopped'));
    void this.watch(worker, id);
    this.next();
  }

  /** All the processes are held and somebody who could work waits: when each has worked much, the one of the longest request is taken back. */
  private relieve(): void {
    clearTimeout(this.relief);
    const held = [...this.workers].flatMap((worker) => (worker.current ? [{ worker, since: worker.current.since }] : [])).sort((a, b) => a.since - b.since);
    const [oldest, newest] = [held[0], held.at(-1)];
    if (!oldest || !newest) return;
    const wait = newest.since + MUCH_MS - performance.now();
    if (wait > 0) this.relief = setTimeout(() => this.next(), wait).unref();
    else this.end(oldest.worker, 'stopped');
  }

  private nextJob(): Waiting | undefined {
    const most = Math.max(1, this.config.workers - 1);
    const running = [...this.workers].flatMap(({ current }) => current?.job.who ?? []);
    const runningMuch = running.filter((who) => this.usedBy(who) >= MUCH_MS).length;
    const used = new Map(this.waiting.map(({ who }) => [who, this.usedBy(who)]));
    const usedOf = ({ who }: Waiting): number => used.get(who) ?? 0;
    return this.waiting
      .filter((job) => !job.out?.aborted && running.filter((who) => who === job.who).length < most && (usedOf(job) < MUCH_MS || runningMuch < most))
      .reduce<Waiting | undefined>((best, job) => (best && usedOf(best) <= usedOf(job) ? best : job), undefined);
  }

  /** The time of the last minute, with what runs now. */
  private usedBy(who: string): number {
    const now = performance.now();
    return [...this.workers].reduce((sum, { current }) => (current?.job.who === who ? sum + now - current.since : sum), this.usage.of(who, now));
  }

  private spent(who: string): NoAnswer {
    // A little under the limit, or the app would come back for one request and wait again.
    return new NoAnswer('spent', Math.max(1000, this.usage.untilUnder(who, ACCOUNT_MS - MUCH_MS, performance.now())));
  }

  private waitingOf(who: string): Waiting[] {
    return this.waiting.filter((job) => job.who === who);
  }

  /** With the line full, a place comes from the account that has the most in it, if that is more than the one who asks. */
  private hasRoom(who: string): boolean {
    if (this.waiting.length < MAX_WAITING) return true;
    const last = this.waiting.map((job) => this.waitingOf(job.who)).reduce((most, jobs) => (jobs.length > most.length ? jobs : most)).at(-1);
    if (!last || this.waitingOf(last.who).length <= this.waitingOf(who).length + 1) return false;
    this.leave(last, new NoAnswer('busy'));
    return true;
  }

  private leave(job: Waiting, reason: NoAnswer): void {
    const at = this.waiting.indexOf(job);
    if (at < 0) return;
    this.waiting.splice(at, 1);
    job.settle(reason);
  }

  private hire(): Worker {
    const worker: Worker = { child: this.start(this.config.memoryMb), jobs: 0, peakMb: 0 };
    this.workers.add(worker);
    worker.child.on('message', (message) => this.finish(worker, message));
    worker.child.on('error', () => this.end(worker, 'stopped'));
    worker.child.on('exit', () => this.end(worker, 'stopped'));
    return worker;
  }

  private finish(worker: Worker, message: unknown): void {
    const { data } = DoneSchema.safeParse(message);
    if (!data || data.id !== worker.current?.id) return;
    clearTimeout(worker.timer);
    this.release(worker, data.reply ?? new NoAnswer('stopped'));
    if (worker.jobs >= MAX_JOBS || worker.peakMb > this.config.memoryMb * REUSED_UNDER) this.end(worker, 'stopped');
    else worker.timer = setTimeout(() => this.end(worker, 'stopped'), this.config.idleMs).unref();
    this.next();
  }

  private release(worker: Worker, outcome: Reply | NoAnswer): void {
    if (!worker.current) return;
    const { job, since } = worker.current;
    delete worker.current;
    this.usage.add(job.who, since, performance.now());
    job.settle(outcome);
  }

  /** Bun gives a process no limit of memory, so its size is looked at from here while it works. */
  private async watch(worker: Worker, id: number): Promise<void> {
    const { pid } = worker.child;
    while (pid !== undefined && worker.current?.id === id && this.workers.has(worker)) {
      worker.peakMb = Math.max(worker.peakMb, (await this.weigh(pid)) ?? 0);
      if (worker.peakMb > this.config.memoryMb && worker.current?.id === id) return this.end(worker, 'heavy');
      await new Promise((done) => setTimeout(done, WEIGH_MS).unref());
    }
  }

  private end(worker: Worker, why: 'slow' | 'heavy' | 'stopped' | 'out'): void {
    if (!this.workers.delete(worker)) return;
    clearTimeout(worker.timer);
    worker.child.kill('SIGKILL');
    this.release(worker, new NoAnswer(why));
    if (!this.closed) this.next();
  }
}
