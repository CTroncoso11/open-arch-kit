import type { ArchNodeInput, ArchZoneInput } from './shared.js';

/** How the things of a language that go one inside another become nodes and zones. */
interface TreeReader<T> {
  idOf(item: T): string;
  isZone(item: T): boolean;
  childrenOf(item: T): Iterable<T>;
  leaf(item: T, id: string): ArchNodeInput;
  zone(item: T, id: string): Pick<ArchZoneInput, 'title' | 'kind' | 'note'>;
}

/** The nodes and zones of an architecture, filled one root at a time. */
export class ZoneTree<T> {
  readonly nodes: ArchNodeInput[] = [];
  readonly zones: ArchZoneInput[] = [];
  readonly nodeIds = new Set<string>();
  /** The first node inside each zone, for the connections that name the zone. */
  readonly firstNodeOf = new Map<string, string | undefined>();

  constructor(private readonly reader: TreeReader<T>) {}

  add(root: T): void {
    this.place(root, this.nodes, this.zones);
  }

  private place(item: T, nodes: ArchNodeInput[], zones: ArchZoneInput[]): string | undefined {
    const { reader } = this;
    const id = reader.idOf(item);
    if (!reader.isZone(item)) {
      nodes.push(reader.leaf(item, id));
      this.nodeIds.add(id);
      return id;
    }
    const inner: ArchNodeInput[] = [];
    const innerZones: ArchZoneInput[] = [];
    let first: string | undefined;
    for (const child of reader.childrenOf(item)) {
      const placed = this.place(child, inner, innerZones);
      first ??= placed;
    }
    const { title, kind, note } = reader.zone(item, id);
    zones.push({ id, title, ...(kind && { kind }), nodes: inner, zones: innerZones, ...(note && { note }) });
    this.firstNodeOf.set(id, first);
    return first;
  }
}
