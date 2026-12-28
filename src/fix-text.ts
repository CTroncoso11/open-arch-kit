import type { Fix, Problem } from 'oak-format/engine/analysis/types.js';

/** More problems than these is a text to write again, not one to mend. */
export const PROBLEMS_TOLD = 40;
const FIXES_TOLD = 2;
const INSERT_MAX = 160;

/** On one line, as an agent can write it. */
function written(insert: string): string {
  const line = insert.trim().replace(/\s*\n\s*/g, ' ⏎ ');
  return `\`${line.length > INSERT_MAX ? `${line.slice(0, INSERT_MAX)}…` : line}\``;
}

function wayOut(fix: Fix): string {
  const insert = fix.edits.map((edit) => edit.insert).find((text) => text.trim() !== '') ?? '';
  switch (fix.kind) {
    case 'use':
      return `escribe ${written(fix.word)}`;
    case 'create':
      return `crea "${fix.name}": ${written(insert)}`;
    case 'close':
      return `cierra con ${written(fix.text)}`;
    case 'add':
      return `agrega ${written(fix.text)}`;
    case 'remove':
      return 'quítalo';
  }
}

/** What an agent, which has no button to press, can write to put a problem right. */
export const withFixText = ({ message, fixes }: Pick<Problem, 'message' | 'fixes'>): string =>
  fixes.length > 0 ? `${message} → ${fixes.slice(0, FIXES_TOLD).map(wayOut).join(', o ')}` : message;
