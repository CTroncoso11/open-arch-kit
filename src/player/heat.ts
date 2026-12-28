/* The drawings of one heat map at each moment, which are almost the same: only what changes from the first one is kept. */

export type Delta = string | readonly (readonly [number, string])[];

const pieces = (markup: string): string[] => markup.split(/(?=<)/);

/** What turns `base` into `other`; the whole one when they do not have the same pieces. */
export function deltaOf(base: string, other: string): Delta {
  const [from, to] = [pieces(base), pieces(other)];
  return from.length === to.length ? to.flatMap((piece, i): [number, string][] => (piece === from[i] ? [] : [[i, piece]])) : other;
}

export function withDelta(base: string, delta: Delta): string {
  if (typeof delta === 'string') return delta;
  const out = pieces(base);
  for (const [i, piece] of delta) out[i] = piece;
  return out.join('');
}
