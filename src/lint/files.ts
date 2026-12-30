import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { extname } from 'oak-format/engine/names.js';
import { DIAGRAM_TYPES } from 'oak-format/engine/types.js';
import { lintTexts } from '../i18n/lint.js';
import { CONFIG_NAME } from './config.js';

export const lintFormat = (path: string): 'oak' | 'json' | undefined => {
  const ext = extname(path).toLowerCase();
  return ext === '.oak' ? 'oak' : ext === '.json' && !/\.excalidraw\.json$/i.test(path) ? 'json' : undefined;
};

const TYPES: readonly string[] = [...DIAGRAM_TYPES, 'pages'];
const TYPE_WRITTEN = new RegExp(`"type"\\s*:\\s*"(?:${TYPES.join('|')})"`);

/** A folder has other .json files. A broken one still counts when it says the type of a diagram, so it is not passed in silence. */
function isDiagramJson(path: string): boolean {
  const text = readFileSync(path, 'utf8');
  try {
    const data: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
    return typeof data === 'object' && data !== null && 'type' in data && typeof data.type === 'string' && TYPES.includes(data.type);
  } catch {
    return TYPE_WRITTEN.test(text);
  }
}

function inFolder(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') return [];
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return inFolder(path);
    const format = entry.name === CONFIG_NAME ? undefined : lintFormat(path);
    return format === 'oak' || (format === 'json' && isDiagramJson(path)) ? [path] : [];
  });
}

/** The diagrams named by the arguments, without repeats. */
export function diagramFiles(inputs: readonly string[]): string[] {
  const files = inputs.flatMap((input) => {
    const stat = statSync(input, { throwIfNoEntry: false });
    if (!stat) throw new Error(lintTexts().missing(input));
    if (!stat.isDirectory()) {
      if (!lintFormat(input)) throw new Error(lintTexts().notADiagram(input));
      return [input];
    }
    const found = inFolder(input).sort();
    if (found.length === 0) throw new Error(lintTexts().noDiagrams(input));
    return found;
  });
  return [...new Set(files)];
}
