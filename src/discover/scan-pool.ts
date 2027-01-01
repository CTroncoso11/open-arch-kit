import { once } from 'node:events';
import { availableParallelism } from 'node:os';
import { Worker, type WorkerOptions } from 'node:worker_threads';
import { scanAll, type FileFacts } from './imports.js';
import type { Cores, SourceFile } from './model.js';

/** With a fourth core it takes a tenth less and 30 MB more. */
const MOST_CORES = 3;
/** Characters of each pack: few trips between threads, and no thread is left alone with a long one at the end. */
const PACK_CHARS = 200_000;

export interface Scanned {
  /** What each file imports, in the order of the files. */
  facts: FileFacts[];
  cores: Cores;
}

interface PoolOptions {
  available?: number;
  worker?: URL;
  workerOptions?: WorkerOptions;
}

function packsOf(files: readonly SourceFile[]): SourceFile[][] {
  const packs: SourceFile[][] = [];
  let size = PACK_CHARS;
  for (const file of files) {
    if (size >= PACK_CHARS) {
      packs.push([]);
      size = 0;
    }
    packs.at(-1)?.push(file);
    size += file.content.length;
  }
  return packs;
}

/** Reads the files with up to three cores at once. A small repository needs only this thread, which also reads what the others could not. */
export async function scanFiles(files: readonly SourceFile[], opts: PoolOptions = {}): Promise<Scanned> {
  const { available = availableParallelism(), worker: url = new URL('./scan-worker.js', import.meta.url), workerOptions } = opts;
  const packs = packsOf(files);
  const threads = Math.min(MOST_CORES, available, packs.length);
  const answers = new Map<number, FileFacts[]>();
  let next = 0;

  /** Says whether the thread read something. */
  const readPacks = async (): Promise<boolean> => {
    let isUseful = false;
    let worker: Worker | undefined;
    const gone = new AbortController();
    try {
      worker = new Worker(url, workerOptions);
      worker.once('exit', () => gone.abort());
      while (next < packs.length) {
        const n = next++;
        const answer = once(worker, 'message', { signal: gone.signal }) as Promise<[FileFacts[]]>;
        worker.postMessage(packs[n]);
        answers.set(n, (await answer)[0]);
        isUseful = true;
      }
    } catch {
      // It could not start or it stopped: its pack is read below.
    } finally {
      await worker?.terminate();
    }
    return isUseful;
  };

  const useful = threads > 1 ? await Promise.all(Array.from({ length: threads }, readPacks)) : [];
  const facts: FileFacts[] = [];
  for (const [n, pack] of packs.entries()) facts.push(...(answers.get(n) ?? (await scanAll(pack))));
  return { facts, cores: { used: Math.max(1, useful.filter(Boolean).length), available } };
}
