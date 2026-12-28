type Listener = (ev: MessageEvent<string>) => void;

/** Stand-in for EventSource: tests open, fail and feed it messages (plain or named) by hand. */
export class FakeEventSource {
  static instances: FakeEventSource[] = [];
  static get last(): FakeEventSource | undefined {
    return FakeEventSource.instances.at(-1);
  }
  onopen: ((ev: Event) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onmessage: Listener | null = null;
  closed = false;
  private readonly listeners = new Map<string, Listener[]>();

  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  close(): void {
    this.closed = true;
  }

  /** A plain message, or a named event (`event: <name>` on the wire) when `name` is given. */
  emit(data: string, name?: string): void {
    const ev = new MessageEvent(name ?? 'message', { data });
    if (name === undefined) this.onmessage?.(ev);
    else for (const l of this.listeners.get(name) ?? []) l(ev);
  }
}
