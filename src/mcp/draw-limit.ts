import { limitImports, sizeOf } from '../convert/growth.js';
import { isObject, isPagesDoc } from '../model/index.js';

/** Letters that the values and the templates of a file may add to a drawing; a big file that uses them in every box adds some thousands. */
const MOST_ADDED_LETTERS = 300_000;
const VALUE_USE = /\{\{([^{}]*)\}\}/g;

let mostPieces = Infinity;

/** For a process that draws for many people: how many pieces one drawing may have. */
export function limitDrawings(pieces: number): void {
  mostPieces = pieces;
  limitImports(pieces);
}

/** What the templates and the values of these files, or packages, weigh; of two with one name, the longest. */
function weightsIn(files: readonly unknown[], key: 'values' | 'templates'): Map<string, number> {
  const weights = new Map<string, number>();
  for (const file of files) {
    const named = isObject(file) ? file[key] : undefined;
    if (!isObject(named)) continue;
    for (const [name, given] of Object.entries(named)) weights.set(name, Math.max(weights.get(name) ?? 0, sizeOf(given).letters));
  }
  return weights;
}

/** The letters that a drawing gets from the values and the templates that it names: a short text can ask for the same long one many times. */
function addedLetters(drawing: unknown, file: unknown): number {
  const packagesOf = (owner: unknown): unknown[] => (isObject(owner) && Array.isArray(owner.packages) ? owner.packages : []);
  const givers = [...new Set([file, drawing])].flatMap((owner) => [owner, ...packagesOf(owner)]);
  const values = weightsIn(givers, 'values');
  const templates = weightsIn(givers, 'templates');
  if (values.size + templates.size === 0) return 0;
  // A name of a package can go after the name of the package.
  const weightOf = (weights: Map<string, number>, name: string): number => weights.get(name) ?? weights.get(name.slice(name.lastIndexOf('.') + 1)) ?? 0;
  const left = [drawing];
  let added = 0;
  while (left.length > 0 && added <= MOST_ADDED_LETTERS) {
    const part = left.pop();
    if (typeof part === 'string') for (const [, name = ''] of part.matchAll(VALUE_USE)) added += weightOf(values, name.trim());
    if (typeof part !== 'object' || part === null) continue;
    if (isObject(part) && typeof part.as === 'string') added += weightOf(templates, part.as);
    for (const inner of Object.values(part)) left.push(inner);
  }
  return added;
}

/** Refuses a drawing that is too big before it takes the time and the memory. Each page of a document is a drawing. `file` has what a page shares with the others. */
export function assertDrawable(data: unknown, file = data): void {
  if (mostPieces === Infinity) return;
  const drawings: unknown[] = isObject(data) && isPagesDoc(data) && Array.isArray(data.pages) ? data.pages.map((page: unknown) => (isObject(page) ? page.diagram : page)) : [data];
  const most = drawings.reduce<number>((max, drawing) => Math.max(max, sizeOf(drawing).pieces), 0);
  if (most > mostPieces) {
    throw new Error(`The drawing has ${most} pieces (boxes, lines, columns…) and here up to ${mostPieces} are drawn at once. Split it into pages or into several diagrams. To read one that already exists, use cloud_read_doc.`);
  }
  if (drawings.some((drawing) => addedLetters(drawing, file) > MOST_ADDED_LETTERS)) {
    throw new Error(`Constants and templates add more than ${MOST_ADDED_LETTERS} letters to the drawing. Use shorter texts in them, or use them in fewer boxes.`);
  }
}
