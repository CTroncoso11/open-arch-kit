import type { Problem } from 'oak-format/engine/analysis/types.js';
import { PROBLEMS_TOLD, withFixText } from '../fix-text.js';

const LINE_MAX = 200;

/** The problems of a text for the model that mends it: where, what, how, and the line as it is. */
export function problemList(problems: readonly Problem[], text: string): string {
  const lines = text.split(/\r?\n/);
  const told = problems.slice(0, PROBLEMS_TOLD).map((problem) => {
    const written = (lines[problem.line - 1] ?? '').trim().slice(0, LINE_MAX);
    return `- line ${problem.line}:${problem.col} ${withFixText(problem)}${written ? `\n  in: ${written}` : ''}`;
  });
  const rest = problems.length - told.length;
  return [...told, ...(rest > 0 ? [`- … and ${rest} more`] : [])].join('\n');
}

export const problemReport = (problems: readonly Problem[], text: string): string =>
  problems.length === 0 ? 'The text has no problems.' : `The text has ${problems.length === 1 ? '1 problem' : `${problems.length} problems`}. Put right:\n${problemList(problems, text)}`;
