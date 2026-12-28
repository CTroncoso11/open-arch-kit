interface Item<T> {
  value: T;
  /** Who has it, from near to far: an address, and the network that it is in. */
  owners: readonly string[];
  expiresAt: number;
}

/** What waits in memory for a while, so many for each owner and so many in all. When it is full it takes no more: nobody loses a place because another asks. */
export class WaitingList<T> {
  private readonly items = new Map<string, Item<T>>();

  constructor(private readonly most: { /** One for each of the owners. */ each: readonly number[]; all: number }) {}

  /** Whether there was a place for it. */
  add(key: string, item: Item<T>, now: number): boolean {
    const own = item.owners.map(() => 0);
    for (const [old, { owners, expiresAt }] of this.items) {
      if (expiresAt <= now) this.items.delete(old);
      else item.owners.forEach((owner, i) => (own[i] = (own[i] ?? 0) + (owners[i] === owner ? 1 : 0)));
    }
    if (own.some((count, i) => count >= (this.most.each[i] ?? 0)) || this.items.size >= this.most.all) return false;
    this.items.set(key, item);
    return true;
  }

  find(key: string, now: number): T | undefined {
    const item = this.items.get(key);
    return item && item.expiresAt > now ? item.value : undefined;
  }

  keepUntil(key: string, expiresAt: number): void {
    const item = this.items.get(key);
    if (item) item.expiresAt = expiresAt;
  }

  delete(key: string): void {
    this.items.delete(key);
  }
}
