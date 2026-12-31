interface UniqueNameOptions {
  /** Goes between a repeated name and its number. */
  separator: string;
  /** Names that differ only in their capital letters are the same one. */
  ignoreCase?: boolean;
  /** The longest name that fits; a longer one is cut, and its number still fits. */
  max?: number;
}

/** Hands out names that do not repeat: the second `a` is `a_2`, the third `a_3`. */
export class UniqueNames {
  private readonly used = new Set<string>();
  /** The number to try next for each base that is taken, so a thousand equal names do not count from 2 each time. */
  private readonly next = new Map<string, number>();
  private readonly separator: string;
  private readonly ignoreCase: boolean;
  private readonly max: number;

  constructor({ separator, ignoreCase = false, max = Infinity }: UniqueNameOptions, used: Iterable<string> = []) {
    this.separator = separator;
    this.ignoreCase = ignoreCase;
    this.max = max;
    for (const name of used) this.used.add(this.keyOf(name));
  }

  private keyOf(name: string): string {
    return this.ignoreCase ? name.toLowerCase() : name;
  }

  take(base: string): string {
    let name = base.slice(0, this.max);
    const key = this.keyOf(name);
    let n = this.next.get(key) ?? 2;
    for (; this.used.has(this.keyOf(name)); n++) {
      const suffix = `${this.separator}${n}`;
      name = `${base.slice(0, this.max - suffix.length)}${suffix}`;
    }
    this.next.set(key, n);
    this.used.add(this.keyOf(name));
    return name;
  }
}
