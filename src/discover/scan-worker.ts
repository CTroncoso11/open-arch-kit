import { parentPort } from 'node:worker_threads';
import { scanAll } from './imports.js';
import type { SourceFile } from './model.js';

/* One of the threads of scan-pool.ts: it answers each pack of files with what each of them imports, in the same order. */
parentPort?.on('message', (files: SourceFile[]) => void scanAll(files).then((found) => parentPort?.postMessage(found)));
