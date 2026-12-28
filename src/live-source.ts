import { dirname, resolve } from 'node:path';
import type { RefResolver } from './diagram-ref.js';
import { servedFile } from './live-http.js';

/** How the `{ file }` references of the source at `abs` resolve. */
export type RefPolicy = (abs: string) => RefResolver;

/** Files mode: from the source's folder, kept to the diagrams inside the watched folder. */
export const insideRoot =
  (root: string): RefPolicy =>
  (abs) =>
  (file) =>
    servedFile(root, resolve(dirname(abs), file));
