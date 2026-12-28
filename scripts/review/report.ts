import type { Fault } from './lib.js';

/* What a review tells at its end: a table for the terminal and `report.md`. */

export type Outcome = 'ok' | 'faults' | 'no cases' | 'hangs' | 'breaks';

export interface CheckResult {
  name: string;
  about: string;
  cases: number;
  ms: number;
  outcome: Outcome;
  faults: Fault[];
  notes: string[];
}

export interface ReviewRun {
  seed: number;
  isLong: boolean;
  ms: number;
  results: CheckResult[];
}

const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

export const isRight = (results: readonly CheckResult[]): boolean => results.length > 0 && results.every(({ outcome }) => outcome === 'ok');

const resultText = ({ outcome, faults }: CheckResult): string => {
  const found = faults.length === 1 ? '1 fault' : `${faults.length} faults`;
  if (outcome === 'faults') return found;
  return faults.length > 0 ? `${outcome}, ${found}` : outcome;
};

const HEAD = ['check', 'cases', 'time', 'result'] as const;
const rowOf = (result: CheckResult): string[] => [result.name, String(result.cases), seconds(result.ms), resultText(result)];

export function tableText(results: readonly CheckResult[]): string {
  const rows = [[...HEAD], ...results.map(rowOf)];
  const widths = HEAD.map((_, column) => Math.max(...rows.map((row) => (row[column] ?? '').length)));
  return rows.map((row) => row.map((cell, column) => cell.padEnd(widths[column] ?? 0)).join('  ').trimEnd()).join('\n');
}

const faultLines = ({ expected, got, input, repeat }: Fault): [string, string][] => [
  ...(input === undefined ? [] : [['input', input] as [string, string]]),
  ['expected', expected],
  ['got', got],
  ['repeat', repeat],
];

const titleOf = ({ what, times }: Fault): string => `${what}${times > 1 ? ` (${times} cases)` : ''}`;

export function faultText(name: string, fault: Fault): string {
  return [`FAULT ${name}: ${titleOf(fault)}`, ...faultLines(fault).map(([key, value]) => `  ${`${key}:`.padEnd(10)}${value.replaceAll('\n', `\n${' '.repeat(12)}`)}`)].join('\n');
}

/** A fence longer than any run of the text, so nothing of an input closes it. */
function fenced(text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map(([run]) => run.length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}text\n${text}\n${fence}`;
}

const cellText = (text: string): string => text.replaceAll('|', '\\|');

export function reportMarkdown({ seed, isLong, ms, results }: ReviewRun): string {
  const table = [HEAD, HEAD.map(() => '---'), ...results.map((result) => rowOf(result).map(cellText))].map((row) => `| ${row.join(' | ')} |`).join('\n');
  const parts = results.map(({ name, about, faults, notes }) =>
    [
      `## ${name}`,
      about,
      ...(notes.length > 0 ? [notes.map((note) => `- ${note}`).join('\n')] : []),
      ...faults.flatMap((fault) => [`### ${titleOf(fault).replaceAll('\n', ' ')}`, fenced(faultLines(fault).map(([key, value]) => `${key}: ${value}`).join('\n'))]),
    ]
      .filter((part) => part !== '')
      .join('\n\n'),
  );
  return `${['# Review', `Seed ${seed}${isLong ? ', long' : ''}, ${seconds(ms)}.`, table, ...parts].join('\n\n')}\n`;
}
