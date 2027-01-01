import { inOwnLang } from 'oak-format/engine/i18n/own-lang.js';
import { ZodError } from 'zod';
import { isD2Name } from './convert/detect.js';
import { detectFormat, importDiagram, type ImportFormat } from './convert/index.js';
import { FIRST_LINE, loadEditable, messageOf, textDiagnostic, tooDeep, tooDeepSource, withoutBom, type LoadedSource } from 'oak-format/engine/editable-source.js';
import { stoppersIn } from 'oak-format/engine/analysis/issues.js';
import { jsonPath, pathText } from 'oak-format/engine/path-text.js';
import type { Diagnostic } from 'oak-format/engine/source-map.js';
import { SOURCE_EXTENSIONS, formatOf, type SourceFormat } from './source-formats.js';

export { SOURCE_EXTENSIONS, formatOf, type SourceFormat };
export type { LoadedSource };

/** First keywords that only the .oak language uses (Mermaid also starts with "mindmap" and "gantt"). */
const OAK_ONLY = new Set(['flow', 'architecture', 'sequence', 'er', 'class', 'state', 'gitgraph', 'chart', 'wireframe', 'sankey', 'topic', 'pages']);

/**
 * What the engine would not draw of an import. Nobody wrote this data, so whoever reads it has to know before it is saved:
 * a file that says the same but does not open is worse than an error.
 */
function refusedIn(data: unknown, text: string): Diagnostic[] {
  return stoppersIn(data).map(({ path, message }) => {
    const wrong = path.reduce<unknown>((at, key) => (typeof at === 'object' && at !== null ? Reflect.get(at, key) : undefined), data);
    // The word itself says the line better than the message, which can name others.
    const word = typeof wrong === 'string' ? textDiagnostic(text, `"${wrong}"`) : undefined;
    const place = word && (word.line > 1 || word.col > 1) ? word : textDiagnostic(text, message);
    return { ...place, message, path: pathText(jsonPath(path)) };
  });
}

function loadImported(text: string, from: ImportFormat): LoadedSource {
  const deep = from === 'excalidraw' ? tooDeep(text) : undefined;
  if (deep) return tooDeepSource(deep);
  try {
    const imported = importDiagram(text, from);
    const data = inOwnLang(imported.data);
    return {
      data,
      errors: refusedIn(data, text),
      losses: imported.losses,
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
  const [, first = '', rest = ''] = /^[^\S\n]*([A-Za-z-]+)(.*)/m.exec(text.replace(/^[^\S\n]*#.*$/gm, '')) ?? [];
  if (OAK_ONLY.has(first) && !isD2Name(rest)) return 'oak';
  return detectFormat(text, filename) ?? 'oak';
}

export class SourceError extends Error {
  /** Whether its lines are of a text that somebody wrote: a diagram given as data has none. */
  readonly hasLines: boolean = true;
  /** How many more there are than the ones told. */
  readonly more: number = 0;

  constructor(file: string, readonly diagnostics: Diagnostic[]) {
    super(diagnostics.map((d) => `${file}:${d.line}:${d.col}  ${d.path ? d.path + ': ' : ''}${d.message}`).join('\n'));
  }
}
