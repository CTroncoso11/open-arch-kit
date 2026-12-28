import { EventEmitter } from 'node:events';
import { spawn, type ChildProcess } from 'node:child_process';
import { constants, getPriority } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { memoryOf } from '../src/mcp/memory.js';
import { NoAnswer, startWorker, WorkerPool, yieldTo, type Work } from '../src/mcp/pool.js';
import { Usage } from '../src/mcp/usage.js';
import type { Job, Reply } from '../src/mcp/wire.js';

const REPLY: Reply = { status: 200, headers: {}, body: '{}' };
const WORK: Work = { request: { headers: {}, body: '' }, caller: { publicUrl: '', innerUrl: '', ticket: '', app: '', scope: '' } };

let lastPid = 0;
/** A process that answers when the test says so. */
class Child extends EventEmitter {
  readonly jobs: Job[] = [];
  readonly pid = ++lastPid;
  killed = false;
  answered = 0;
  send(job: Job): boolean {
    this.jobs.push(job);
    return true;
  }
  kill(): boolean {
    this.killed = true;
    return true;
  }
  answer(): void {
    this.answered += 1;
    this.emit('message', { id: this.jobs.at(-1)?.id, reply: REPLY });
  }
}

const pools: WorkerPool[] = [];
afterEach(() => {
  for (const pool of pools.splice(0)) pool.close();
});
function start(config: Partial<ConstructorParameters<typeof WorkerPool>[0]> = {}, memory: (child: Child) => number = () => 100): { pool: WorkerPool; children: Child[] } {
  const children: Child[] = [];
  const pool = new WorkerPool(
    { workers: 2, timeoutMs: 5000, waitMs: 5000, idleMs: 5000, memoryMb: 768, ...config },
    () => {
      const child = new Child();
      children.push(child);
      return child as unknown as ChildProcess;
    },
    async (pid) => children.filter((child) => child.pid === pid).map(memory)[0],
  );
  pools.push(pool);
  return { pool, children };
}
const why = (work: Promise<Reply>): Promise<string> => work.then(() => 'answered', (err: NoAnswer) => err.why);

describe('the processes that answer the apps', () => {
  it('start when there is work, and one is used again', async () => {
    const { pool, children } = start();
    expect(children).toHaveLength(0);
    for (let i = 0; i < 3; i++) {
      const done = pool.run('ana', WORK);
      children[0]?.answer();
      expect(await done).toEqual(REPLY);
    }
    expect(children).toHaveLength(1);
  });

  it('are never all of one person', async () => {
    const { pool, children } = start();
    const first = [pool.run('ana', WORK), pool.run('ana', WORK)];
    expect(children).toHaveLength(1);
    const other = pool.run('beto', WORK);
    expect(children).toHaveLength(2);
    children[1]?.answer();
    await other;
    children[0]?.answer();
    await first[0];
    expect(children.flatMap(({ jobs }) => jobs)).toHaveLength(3);
    for (const child of children) child.answer();
    await first[1];
  });

  it('are ended when they take long, and the next request gets a new one', async () => {
    const { pool, children } = start({ workers: 1, timeoutMs: 30 });
    const [slow, next] = [why(pool.run('ana', WORK)), pool.run('ana', WORK)];
    expect(await slow).toBe('slow');
    expect(children[0]?.killed).toBe(true);
    children[1]?.answer();
    expect(await next).toEqual(REPLY);
  });

  it('say that the work stopped when they end alone', async () => {
    const { pool, children } = start();
    const work = why(pool.run('ana', WORK));
    children[0]?.emit('exit', 1);
    expect(await work).toBe('stopped');
  });

  it('do not take work without an end', async () => {
    const { pool } = start({ workers: 1, waitMs: 30 });
    const all = Array.from({ length: 24 }, () => why(pool.run('ana', WORK)));
    pool.close();
    expect((await Promise.all(all)).filter((reason) => reason === 'busy')).toHaveLength(3);
    const late = start({ workers: 1, waitMs: 30 });
    void why(late.pool.run('ana', WORK));
    expect(await why(late.pool.run('ana', WORK))).toBe('busy');
  });

  it('end when nobody asks', async () => {
    const { pool, children } = start({ idleMs: 20 });
    const work = pool.run('ana', WORK);
    children[0]?.answer();
    await work;
    await new Promise((done) => setTimeout(done, 60));
    expect(children[0]?.killed).toBe(true);
  });

  it('are ended when they take too much memory, and the next request gets a new one', async () => {
    const { pool, children } = start({ workers: 1 }, ({ pid }) => (pid === children[0]?.pid ? 800 : 100));
    const [heavy, next] = [why(pool.run('ana', WORK)), pool.run('ana', WORK)];
    expect(await heavy).toBe('heavy');
    expect(children[0]?.killed).toBe(true);
    children[1]?.answer();
    expect(await next).toEqual(REPLY);
  });

  it('do not work again after a request that took much, so the next one has all the memory', async () => {
    const { pool, children } = start({ workers: 1 }, () => 600);
    const work = pool.run('ana', WORK);
    await new Promise((done) => setTimeout(done, 20));
    children[0]?.answer();
    expect(await work).toEqual(REPLY);
    expect(children[0]?.killed).toBe(true);
  });

  it('drop at once what waits or runs for an app that is out, and nothing else', async () => {
    const { pool, children } = start();
    const out = new AbortController();
    const mine = [why(pool.run('ana', WORK, out.signal)), why(pool.run('ana', WORK, out.signal))];
    const other = pool.run('beto', WORK);
    out.abort();
    expect(await Promise.all(mine)).toEqual(['out', 'out']);
    expect(children.map(({ killed }) => killed)).toEqual([true, false]);
    children[1]?.answer();
    expect(await other).toEqual(REPLY);
    expect(await why(pool.run('ana', WORK, out.signal))).toBe('out');
    expect(children.flatMap(({ jobs }) => jobs)).toHaveLength(2);
  });
});

describe('the time of the processes', () => {
  afterEach(() => vi.useRealTimers());

  /** `who` has a process for that long. */
  async function work(pool: WorkerPool, children: Child[], who: string, ms: number): Promise<void> {
    const done = pool.run(who, WORK);
    vi.advanceTimersByTime(ms);
    children.find(({ jobs, answered }) => jobs.length > answered)?.answer();
    await done;
  }
  const slowClock = (config: Parameters<typeof start>[0] = {}): ReturnType<typeof start> => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    return start({ timeoutMs: 60_000, waitMs: 60_000, idleMs: 600_000, ...config });
  };
  const errorOf = (work: Promise<Reply>): Promise<unknown> => work.catch((err: unknown) => err);

  it('has a limit for one request, though the settings give more', async () => {
    const { pool } = slowClock();
    const slow = why(pool.run('ana', WORK));
    vi.advanceTimersByTime(pool.longestMs);
    expect([pool.longestMs, await slow]).toEqual([30_000, 'slow']);
  });

  it('has a limit for one account in a minute, which says when to come back, and the others go on', async () => {
    const { pool, children } = slowClock();
    await work(pool, children, 'ana', 16_000);
    await work(pool, children, 'ana', 16_000);
    const refused = await errorOf(pool.run('ana', WORK));
    expect(refused).toMatchObject({ why: 'spent' });
    const wait = refused instanceof NoAnswer ? refused.retryMs : 0;
    expect(wait).toBeGreaterThan(28_000);
    expect(wait).toBeLessThan(60_000);
    await work(pool, children, 'beto', 100);
    vi.advanceTimersByTime(wait);
    await work(pool, children, 'ana', 100);
  });

  it('is spent also by what ends badly, and what waits is told at once', async () => {
    const { pool, children } = slowClock();
    const [slow, waits] = [why(pool.run('ana', WORK)), why(pool.run('ana', WORK))];
    vi.advanceTimersByTime(30_000);
    expect([await slow, await waits, await why(pool.run('ana', WORK))]).toEqual(['slow', 'spent', 'spent']);
    expect(children.flatMap(({ jobs }) => jobs)).toHaveLength(1);
  });

  it('goes first to the account that had less of it', async () => {
    const { pool, children } = slowClock({ workers: 1 });
    await work(pool, children, 'ana', 5000);
    const order: string[] = [];
    const all = ['carla', 'ana', 'ana', 'beto'].map((who) => pool.run(who, WORK).then(() => order.push(who)));
    for (let i = 0; i < all.length; i++) {
      children[0]?.answer();
      await vi.advanceTimersByTimeAsync(1);
    }
    await Promise.all(all);
    expect(order).toEqual(['carla', 'beto', 'ana', 'ana']);
  });

  it('is never all of those who work much: one process is left for the others', async () => {
    const { pool, children } = slowClock();
    await work(pool, children, 'ana', 11_000);
    await work(pool, children, 'beto', 11_000);
    const much = [pool.run('ana', WORK), pool.run('beto', WORK)];
    const running = (): number => children.filter(({ jobs, answered }) => jobs.length > answered).length;
    expect(running()).toBe(1);
    const other = pool.run('carla', WORK);
    expect(running()).toBe(2);
    while (running() > 0) {
      for (const child of children) if (child.jobs.length > child.answered) child.answer();
      await vi.advanceTimersByTimeAsync(1);
    }
    await Promise.all([...much, other]);
  });

  it('is taken back from the longest request when new accounts hold all the processes and somebody waits', async () => {
    const { pool, children } = slowClock();
    const [first, second] = [why(pool.run('mala1', WORK)), pool.run('mala2', WORK)];
    const other = pool.run('carla', WORK);
    await vi.advanceTimersByTimeAsync(9_900);
    expect(children).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(200);
    expect(await first).toBe('stopped');
    expect([children.length, children[1]?.killed]).toEqual([3, false]);
    for (const child of children.slice(1)) child.answer();
    expect(await Promise.all([second, other])).toEqual([REPLY, REPLY]);
  });

  it('is not taken back when nobody waits', async () => {
    const { pool, children } = slowClock();
    const long = [pool.run('ana', WORK), pool.run('beto', WORK)];
    await vi.advanceTimersByTimeAsync(20_000);
    for (const child of children) child.answer();
    expect(await Promise.all(long)).toEqual([REPLY, REPLY]);
  });

  it('is given to all that an agent asks for at once', async () => {
    const { pool, children } = slowClock();
    const all = Array.from({ length: 15 }, () => pool.run('ana', WORK));
    for (let i = 0; i < all.length; i++) {
      children[0]?.answer();
      await vi.advanceTimersByTimeAsync(1);
    }
    expect(await Promise.all(all)).toHaveLength(15);
  });

  it('is waited for by everybody, though a few accounts fill the line', async () => {
    const { pool } = slowClock({ workers: 1 });
    const crowd = Array.from({ length: 70 }, (_, i) => why(pool.run(`cuenta${i % 9}`, WORK)));
    const other = why(pool.run('carla', WORK));
    pool.close();
    expect((await Promise.all(crowd)).filter((reason) => reason === 'busy').length).toBeGreaterThan(0);
    expect(await other).toBe('stopped');
  });
});

describe('the time of an account', () => {
  it('is the one of the last minute', () => {
    const usage = new Usage();
    usage.add('ana', 0, 10_000);
    usage.add('ana', 20_000, 25_000);
    expect([usage.of('ana', 25_000), usage.of('ana', 65_000), usage.of('ana', 90_000), usage.of('beto', 25_000)]).toEqual([15_000, 10_000, 0, 0]);
  });

  it('tells how long until it is under a limit', () => {
    const usage = new Usage();
    usage.add('ana', 0, 10_000);
    usage.add('ana', 20_000, 25_000);
    for (const most of [0, 3000, 5000, 12_000]) {
      const wait = usage.untilUnder('ana', most, 25_000);
      expect(usage.of('ana', 25_000 + wait)).toBeLessThanOrEqual(most);
      expect(usage.of('ana', 25_000 + wait - 100)).toBeGreaterThan(most);
    }
    expect(usage.untilUnder('ana', 15_000, 25_000)).toBe(0);
  });
});

describe('the priority of a process', () => {
  it('is lower than the one of the server', () => {
    const child = startWorker(200);
    try {
      expect(getPriority(child.pid)).toBeGreaterThanOrEqual(constants.priority.PRIORITY_BELOW_NORMAL);
    } finally {
      child.kill('SIGKILL');
    }
  });

  it('stays as it is where the system does not let change it', () => {
    const refuse = vi.fn(() => {
      throw new Error('EACCES');
    });
    expect(() => yieldTo(1, refuse)).not.toThrow();
    expect(refuse).toHaveBeenCalledOnce();
  });
});

describe('the memory of a process', () => {
  it('is known from outside while it works, and unknown when it is gone', async () => {
    const child = spawn(process.execPath, ['-e', 'const kept = Buffer.alloc(300 * 1024 * 1024, 1); console.log("listo"); for (;;) kept[0] = 1;'], { stdio: ['ignore', 'pipe', 'ignore'] });
    const gone = new Promise((done) => child.once('exit', done));
    try {
      await new Promise((done) => child.stdout.once('data', done));
      expect(await memoryOf(child.pid ?? 0)).toBeGreaterThan(300);
    } finally {
      child.kill('SIGKILL');
      await gone;
    }
    expect(await memoryOf(child.pid ?? 0)).toBeUndefined();
  });
});
