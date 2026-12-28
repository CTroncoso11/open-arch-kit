import { inOwnLang } from 'oak-format/engine/i18n/own-lang.js';
import { ZodError } from 'zod';
import { detectFormat, importDiagram, type ImportFormat } from './convert/index.js';
import { FIRST_LINE, loadEditable, messageOf, textDiagnostic, tooDeep, tooDeepSource, withoutBom, type LoadedSource } from 'oak-format/engine/editable-source.js';
import { extname } from 'oak-format/engine/names.js';
import { jsonPath, pathText } from 'oak-format/engine/path-text.js';
import type { Diagnostic } from 'oak-format/engine/source-map.js';

export type { LoadedSource };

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

/** First keywords that only the .oak language uses (Mermaid also starts with "mindmap" and "gantt"). */
const OAK_ONLY = new Set(['flow', 'architecture', 'sequence', 'er', 'class', 'state', 'gitgraph', 'chart', 'wireframe', 'sankey', 'topic', 'pages']);

function loadImported(text: string, from: ImportFormat): LoadedSource {
  const deep = from === 'excalidraw' ? tooDeep(text) : undefined;
  if (deep) return tooDeepSource(deep);
  try {
    const imported = importDiagram(text, from);
    const r = { ...imported, data: inOwnLang(imported.data) };
    return {
      data: r.data,
      errors: [],
      losses: r.losses,
      diagnose: (err) =>
        err instanceof ZodError
          ? err.issues.map((i) => ({ ...FIRST_LINE, message: i.message, path: pathText(jsonPath(i.path)) }))
          : [textDiagnostic(text, messageOf(err))],
    };
  } catch (err) {
    return { data: undefined, errors: [textDiagnostic(text, messageOf(err))], losses: [], diagnose: (e) => [textDiagnostic(text, messageOf(e))] };
  }
}

export function loadSource(raw: string, format: SourceFormat): LoadedSource {
  return format === 'json' || format === 'oak' ? loadEditable(raw, format) : loadImported(withoutBom(raw), format);
}

/** Format from the file name, falling back to sniffing the text (for pasted content). */
export function sourceFormat(text: string, filename?: string): SourceFormat {
  const byName = filename ? formatOf(filename) : undefined;
  if (byName) return byName;
  if (detectFormat(text, filename) === 'excalidraw') return 'excalidraw';
  if (text.trimStart().startsWith('{')) return 'json';
  const first = /^[^\S\n]*([A-Za-z-]+)/m.exec(text.replace(/^[^\S\n]*#.*$/gm, ''))?.[1];
  if (first && OAK_ONLY.has(first)) return 'oak';
  return detectFormat(text, filename) ?? 'oak';
}

export class SourceError extends Error {
  constructor(file: string, readonly diagnostics: Diagnostic[]) {
    super(diagnostics.map((d) => `${file}:${d.line}:${d.col}  ${d.path ? d.path + ': ' : ''}${d.message}`).join('\n'));
  }
}
