import type { Problem } from 'oak-format/engine/analysis/types.js';
import type { Diagnostic } from 'oak-format/engine/source-map.js';

/** What stops the whole drawing: the notices are only told. */
export const errorsOf = (problems: readonly Problem[]): Problem[] => problems.filter(({ isNotice }) => !isNotice);

/** An error that the analysis did not make: nobody knows how to put it right with one tap. */
export const problemOf = (diagnostic: Diagnostic): Problem => ({ ...diagnostic, fixes: [] });

const isSaid = (errors: readonly Problem[], { line, col, endCol, message }: Diagnostic): boolean =>
  errors.some((e) => e.message === message || (e.line === line && e.col < endCol && col < e.endCol));

/** The problems with the errors that only the drawing found, in the order of the text. One around the word of an error is that same one, seen from further away. */
export function withDrawingErrors(problems: readonly Problem[], found: readonly Diagnostic[]): Problem[] {
  const errors = errorsOf(problems);
  return [...problems, ...found.filter((d) => !isSaid(errors, d)).map(problemOf)].sort((a, b) => a.line - b.line || a.col - b.col);
}
