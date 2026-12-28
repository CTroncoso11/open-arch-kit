import { analyze } from 'oak-format/engine/analysis/analyze.js';
import type { Analysis } from 'oak-format/engine/analysis/types.js';
import { uiLang, type Lang } from 'oak-format/engine/i18n/lang.js';
import type { EditableFormat } from '../api/schemas';

interface Done {
  text: string;
  format: EditableFormat;
  lang: Lang;
  analysis: Analysis;
}

/** Another page of the same text, or an icon that arrives for the drawing, asks for the same analysis again. */
let last: Done | undefined;

/**
 * The analysis of a text, made once while the text does not change. `waiting` gives the icons whose file did not come yet:
 * an analysis that asked for one says that it does not exist, so there is none until the file is here.
 */
export function analysisOf(text: string, format: EditableFormat, waiting: () => readonly string[]): Analysis | undefined {
  const lang = uiLang();
  if (last?.text === text && last.format === format && last.lang === lang) return last.analysis;
  const before = new Set(waiting());
  const analysis = analyze(text, format);
  if (waiting().some((name) => !before.has(name))) return undefined;
  last = { text, format, lang, analysis };
  return analysis;
}
