import { MAX_NESTING } from 'oak-format/engine/editable-source.js';
import { convertGrowthTexts } from '../i18n/convert-growth.js';

/** Many more than a person can read in one drawing, and fewer than what stops a browser. */
const MOST_PIECES = 200_000;
/** A big file that uses its classes and constants in every box takes some tens of thousands. */
const MOST_STEPS = 1_000_000;
/** Letters that any text may become, and how many more for each one that it has. */
const FREE_LETTERS = 5_000_000;
const LETTERS_FOR_EACH = 10;

let mostPieces = MOST_PIECES;

/** For a process that draws for many people: how many pieces may come out of one text. */
export const limitImports = (pieces: number): void => void (mostPieces = Math.min(pieces, MOST_PIECES));

/** Refuses the pieces that a short text multiplies into, before they take their memory. */
export function assertPieces(pieces: number): void {
  if (pieces > mostPieces) throw new Error(convertGrowthTexts().pieces(mostPieces));
}

/** What a text makes the import do again and again with its own definitions. */
export class Steps {
  private done = 0;

  spend(steps: number): void {
    this.done += steps;
    if (this.done > MOST_STEPS) throw new Error(convertGrowthTexts().steps);
  }
}

export const tooDeep = (): Error => new Error(convertGrowthTexts().tooDeep(MAX_NESTING));

export interface Size {
  /** Each object: the boxes, lines, columns, actions… that a drawing is made of. */
  pieces: number;
  /** As written: a text that many pieces share counts for each of them. */
  letters: number;
  /** Pieces inside of pieces. */
  levels: number;
}

export function sizeOf(data: unknown): Size {
  let level = [data];
  const size: Size = { pieces: 0, letters: 0, levels: 0 };
  while (level.length > 0) {
    const inner: unknown[] = [];
    let hasPieces = false;
    for (const value of level) {
      if (typeof value === 'string') size.letters += value.length;
      if (typeof value !== 'object' || value === null) continue;
      if (!Array.isArray(value)) {
        size.pieces += 1;
        hasPieces = true;
      }
      for (const part of Object.values(value)) inner.push(part);
    }
    if (hasPieces) size.levels += 1;
    level = inner;
  }
  return size;
}

/** Refuses an import that is much longer, or deeper, than a text like that one gives. */
export function assertFits(data: unknown, text: string): void {
  const { pieces, letters, levels } = sizeOf(data);
  assertPieces(pieces);
  if (levels > MAX_NESTING) throw tooDeep();
  if (letters > FREE_LETTERS + LETTERS_FOR_EACH * text.length) throw new Error(convertGrowthTexts().letters);
}
