import { importD2 } from './d2/index.js';
import { detect } from './detect.js';
import { importExcalidraw } from './excalidraw/index.js';
import { assertFits, tooDeep } from './growth.js';
import { importMermaid } from './mermaid/index.js';
import { importStructurizr } from './structurizr/index.js';

export type ImportFormat = 'mermaid' | 'd2' | 'structurizr' | 'excalidraw';

export interface Imported {
  /** Plain JSON spec input (what a ".json" file holds), not yet validated. */
  data: unknown;
  /** Human-readable notes, in the editor language, about anything that could not be carried over. */
  losses: string[];
}

export function detectFormat(text: string, filename?: string): ImportFormat | undefined {
  return detect(text, filename);
}

export function importDiagram(text: string, from: ImportFormat): Imported {
  try {
    const imported = read(text, from);
    assertFits(imported.data, text);
    return imported;
  } catch (err) {
    throw err instanceof RangeError ? tooDeep() : err;
  }
}

function read(text: string, from: ImportFormat): Imported {
  switch (from) {
    case 'mermaid':
      return importMermaid(text);
    case 'd2':
      return importD2(text);
    case 'structurizr':
      return importStructurizr(text);
    case 'excalidraw':
      return importExcalidraw(text);
  }
}
