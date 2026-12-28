const MINUTE_MS = 60_000;

/** From when to when an account had a process. */
interface Span {
  from: number;
  to: number;
}

/** How long each account had the processes in the last minute. */
export class Usage {
  private readonly spans = new Map<string, Span[]>();

  add(who: string, from: number, to: number): void {
    this.forget(to);
    this.spans.set(who, [...(this.spans.get(who) ?? []), { from, to }]);
  }

  of(who: string, now: number): number {
    return this.recent(who, now).reduce((sum, { from, to }) => sum + to - from, 0);
  }

  /** How long until the account is under `most` again, if it does nothing. */
  untilUnder(who: string, most: number, now: number): number {
    let over = this.of(who, now) - most;
    if (over <= 0) return 0;
    for (const { from, to } of this.recent(who, now)) {
      if (over <= to - from) return Math.max(0, from + over + MINUTE_MS - now);
      over -= to - from;
    }
    return 0;
  }

  /** What is left in the minute of each time, the first one before. */
  private recent(who: string, now: number): Span[] {
    const start = now - MINUTE_MS;
    return (this.spans.get(who) ?? []).flatMap(({ from, to }) => (to > start ? [{ from: Math.max(from, start), to }] : []));
  }

  private forget(now: number): void {
    for (const who of [...this.spans.keys()]) {
      const recent = this.recent(who, now);
      if (recent.length > 0) this.spans.set(who, recent);
      else this.spans.delete(who);
    }
  }
}
