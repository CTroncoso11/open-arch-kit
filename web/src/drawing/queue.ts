export type DropReason = 'replaced' | 'aborted';

export interface QueueJob<T> {
  value: T;
  /** Higher values run first; jobs with the same priority run in insertion order. */
  priority: number;
  key?: string;
  signal?: AbortSignal;
  onDropped: (why: DropReason) => void;
}

interface Waiting<T> {
  value: T;
  priority: number;
  key: string | undefined;
  sequence: number;
  detach: (() => void) | undefined;
  onDropped: (why: DropReason) => void;
}

export class JobQueue<T> {
  private readonly waiting: Waiting<T>[] = [];
  private readonly byKey = new Map<string, Waiting<T>>();
  private sequence = 0;

  get size(): number {
    return this.waiting.length;
  }

  has(key: string): boolean {
    return this.byKey.has(key);
  }

  add(job: QueueJob<T>): void {
    if (job.signal?.aborted) {
      job.onDropped('aborted');
      return;
    }
    if (job.key !== undefined) {
      const previous = this.byKey.get(job.key);
      if (previous) this.drop(previous, 'replaced');
    }
    const entry: Waiting<T> = {
      value: job.value,
      priority: job.priority,
      key: job.key,
      sequence: this.sequence++,
      detach: undefined,
      onDropped: job.onDropped,
    };
    if (job.signal) {
      const signal = job.signal;
      const onAbort = (): void => {
        this.drop(entry, 'aborted');
      };
      entry.detach = () => signal.removeEventListener('abort', onAbort);
      signal.addEventListener('abort', onAbort, { once: true });
    }
    this.waiting.push(entry);
    if (entry.key !== undefined) this.byKey.set(entry.key, entry);
  }

  take(): T | undefined {
    const first = this.waiting[0];
    if (!first) return undefined;
    let bestIndex = 0;
    let best = first;
    for (let i = 1; i < this.waiting.length; i++) {
      const candidate = this.waiting[i];
      if (!candidate) continue;
      if (candidate.priority > best.priority || (candidate.priority === best.priority && candidate.sequence < best.sequence)) {
        best = candidate;
        bestIndex = i;
      }
    }
    this.waiting.splice(bestIndex, 1);
    this.forget(best);
    return best.value;
  }

  private drop(entry: Waiting<T>, why: DropReason): void {
    const index = this.waiting.indexOf(entry);
    if (index === -1) return;
    this.waiting.splice(index, 1);
    this.forget(entry);
    entry.onDropped(why);
  }

  private forget(entry: Waiting<T>): void {
    if (entry.key !== undefined && this.byKey.get(entry.key) === entry) this.byKey.delete(entry.key);
    entry.detach?.();
    entry.detach = undefined;
  }
}
