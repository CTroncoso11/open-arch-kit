interface FreeIdRules {
  /** What goes between the name and its number. */
  separator?: string;
  /** The longest name there can be: the start is cut, so the number always fits. */
  max?: number;
}

/** The name, or the first one with a number after it that nobody has: `latido`, `latido-2`… */
export function freeId(base: string, taken: readonly string[] | ((id: string) => boolean), { separator = '-', max = Infinity }: FreeIdRules = {}): string {
  const isTaken = typeof taken === 'function' ? taken : (id: string): boolean => taken.includes(id);
  let id = base;
  for (let n = 2; isTaken(id); n++) {
    const end = `${separator}${n}`;
    id = `${base.slice(0, max - end.length)}${end}`;
  }
  return id;
}
