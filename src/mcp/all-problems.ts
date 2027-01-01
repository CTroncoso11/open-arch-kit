import { analyze } from 'oak-format/engine/analysis/analyze.js';
import type { Problem } from 'oak-format/engine/analysis/types.js';
import type { Diagnostic } from 'oak-format/engine/source-map.js';
import { checkDiagram } from 'oak-format/engine/read-diagram.js';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import { loadDoc, type Doc } from '../doc-text.js';
import { PROBLEMS_TOLD, withFixText } from '../fix-text.js';
import { isPagesInput } from '../pages.js';
import { errorsOf, withDrawingErrors } from '../problems.js';
import { SourceError, loadSource, sourceFormat, type SourceFormat } from '../source.js';
import { assertDrawable } from './draw-limit.js';
import { otherName } from './other-names.js';

/** Only the first `PROBLEMS_TOLD` are told, so the ones far behind are not compared with each other: that time grows with their square. */
const COMPARED = 200;

/** What the check of a whole diagram refuses first. */
function checkedIn(text: string, format: 'oak' | 'json'): readonly Diagnostic[] {
  try {
    loadDoc(text, '', format).check(checkDiagram);
    return [];
  } catch (err) {
    if (err instanceof SourceError) return err.diagnostics;
    throw err;
  }
}

/** Without its `format` number, a text hides the mistakes behind it and has others that are not so: they are looked for with the number written. */
function analyzed(text: string, format: 'oak' | 'json', found: readonly Diagnostic[]): { problems: Problem[]; found: readonly Diagnostic[] } {
  const { problems } = analyze(text, format);
  const lacking = problems.filter(({ fixes }) => fixes.some((fix) => fix.kind === 'add' && /^format \d$/.test(fix.text)));
  const edit = lacking.flatMap(({ fixes }) => fixes.flatMap(({ edits }) => edits)).find(({ insert }) => !insert.includes('\n'));
  if (edit === undefined) return { problems, found };
  const whole = text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
  return { problems: [...lacking.slice(0, 1), ...analyze(whole, format).problems].sort((a, b) => a.line - b.line || a.col - b.col), found: checkedIn(whole, format) };
}

/** All that is wrong in a text, the first error found included. A file takes no notices, so here they are errors too. */
function allIn(text: string, format: SourceFormat, found: readonly Diagnostic[]): Diagnostic[] {
  if (format !== 'oak' && format !== 'json') return [...found];
  const { problems: all, found: still } = analyzed(text, format, found);
  const near = still.slice(0, COMPARED);
  const isKnownBetter = ({ fixes, line, col, message }: Problem): boolean => fixes.length === 0 && near.some((d) => d.line === line && d.col === col && d.message !== message);
  const problems = all.filter((problem) => !isKnownBetter(problem));
  const plain = problems.map(({ line, col, endCol, message, path, fixes }) => ({ line, col, endCol, message, path, fixes }));
  return [...withDrawingErrors(plain.slice(0, COMPARED), near), ...plain.slice(COMPARED)].map(({ line, col, endCol, path, ...problem }) => ({ line, col, endCol, path, message: withFixText(problem) + otherName(path, problem.message) }));
}

/** The format of a text without a file. A long row of empty lines goes as one: `sourceFormat` would read the rest of it again from each. */
export const inlineFormat = (text: string): SourceFormat => sourceFormat(text.replace(/\s{100,}/g, (row) => (row.includes('\n') ? '\n' : ' ')));

/** A diagram that was refused, with all that is wrong in it. Without a name, it is one that the agent gave as data: it has no lines to go to. */
class RefusedDiagram extends SourceError {
  override readonly hasLines: boolean;
  override readonly more: number;

  constructor(name: string | undefined, diagnostics: Diagnostic[]) {
    const told = diagnostics.slice(0, PROBLEMS_TOLD);
    super(name ?? '', told);
    this.hasLines = name !== undefined;
    this.more = diagnostics.length - told.length;
    if (name === undefined) this.message = told.map(({ path, message }) => `• ${path ? `${path}: ` : ''}${message}`).join('\n');
    if (this.more > 0) this.message += `\n… and ${this.more} more problems.`;
  }
}

/** `loadDoc`, but what it refuses, now or later in `check` and `fail`, tells all that is wrong in the text. */
export function openText(text: string, name: string, format: SourceFormat = sourceFormat(text, name)): Doc {
  const refused = (err: SourceError): RefusedDiagram => new RefusedDiagram(name, allIn(text, format, err.diagnostics));
  let doc: Doc;
  try {
    doc = loadDoc(text, name, format);
  } catch (err) {
    throw err instanceof SourceError ? refused(err) : err;
  }
  const fail = (err: unknown): SourceError => (err instanceof SourceError ? err : refused(doc.fail(err)));
  return { ...doc, fail, check: checker(doc.data, fail) };
}

/** The same for a diagram that comes as data. */
export function openData(data: Record<string, unknown>): Pick<Doc, 'data' | 'check' | 'fail'> {
  const fail = (err: unknown): SourceError => {
    if (err instanceof SourceError) return err;
    const text = JSON.stringify(data, null, 2);
    return new RefusedDiagram(undefined, allIn(text, 'json', loadSource(text, 'json').diagnose(err)));
  };
  return { data, fail, check: checker(data, fail) };
}

const checker =
  (data: unknown, fail: (err: unknown) => SourceError): Doc['check'] =>
  (work) => {
    try {
      return work(data);
    } catch (err) {
      throw fail(err);
    }
  };

/** Refuses a text with mistakes. Some are only found by drawing it, which is slow: it is drawn when the analysis saw one. */
export async function assertSound(doc: Doc): Promise<void> {
  assertDrawable(doc.data);
  doc.check(checkDiagram);
  const { text, format, data, fail } = doc;
  if ((format !== 'oak' && format !== 'json') || isPagesInput(data) || errorsOf(analyze(text, format).problems).length === 0) return;
  await renderDiagram(doc.check(parseDiagram)).catch((err: unknown) => {
    throw fail(err);
  });
}
