import { extname } from 'oak-format/engine/names.js';
import type { ImportFormat } from './convert/index.js';

/* The names of the formats, apart: the server writes diagrams, and must not load what reads and checks the others. */

/** Every text format a diagram file can be written in. JSON and .oak are editable; the rest are imported on read. */
export type SourceFormat = 'json' | 'oak' | ImportFormat;

export const SOURCE_EXTENSIONS: Readonly<Record<string, SourceFormat>> = {
  '.json': 'json',
  '.oak': 'oak',
  '.mmd': 'mermaid',
  '.mermaid': 'mermaid',
  '.d2': 'd2',
  '.dsl': 'structurizr',
  '.excalidraw': 'excalidraw',
};

export function formatOf(path: string): SourceFormat | undefined {
  if (/\.excalidraw\.json$/i.test(path)) return 'excalidraw';
  return SOURCE_EXTENSIONS[extname(path).toLowerCase()];
}
