import { endOffsets, placeEvents } from 'oak-format/engine/model/data/topic/place.js';
import { DATA_LIMITS } from 'oak-format/engine/model/data/types.js';
import type { Json, JsonObject } from 'oak-format/engine/model/model.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import { findLoop, SANKEY_LIMITS } from 'oak-format/engine/model/parts/sankey.js';
import { TopicEventSchema } from 'oak-format/engine/specs/topic-shape.js';
import { withIdsApart } from './ids-apart.js';

/* What a merge can leave wrong in a Sankey, in a chart and in a topic. */

const endsOf = (link: JsonObject): { from: string; to: string } => ({ from: String(link.from), to: String(link.to) });

/** One person made the diagram read a table while another one wrote its values by hand: the table stays. */
export const fromTable = (diagram: JsonObject, written: readonly string[]): JsonObject =>
  diagram.data === undefined || !written.some((key) => diagram[key] !== undefined) ? diagram : Object.fromEntries(Object.entries(diagram).filter(([key]) => !written.includes(key)));

/** One person read a table while another one drew a link, or the links of two people make a loop: the table stays, and the link that closes the loop goes. */
export function healSankey(diagram: JsonObject): JsonObject {
  const named = withIdsApart(diagram, 'nodes');
  if (!Array.isArray(named.links) || named.links.length === 0) return named;
  if (named.data !== undefined) return fromTable(named, ['links']);
  const links = objects(named.links);
  if (links.length < named.links.length || links.length > SANKEY_LIMITS.links) return named;
  let open = links;
  for (let found = findLoop(open.map(endsOf)); found; found = findLoop(open.map(endsOf))) {
    const { link } = found;
    open = open.filter((_, i) => i !== link);
  }
  return open === links ? named : { ...named, links: open };
}

const isOffset = (value: Json): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;

const without = (event: JsonObject, key: 'partition' | 'offset'): JsonObject => Object.fromEntries(Object.entries(event).filter(([name]) => name !== key));

/**
 * The place that an event cannot have goes: it takes the one of its key, or the next one. An event never moves the ones
 * before it, and its offset never changes a partition, so one look at each is enough.
 */
function healEvents(events: Json[], partitions: number): Json[] {
  const read = TopicEventSchema.array().safeParse(events);
  if (!read.success) return events;
  const isIn = (partition: number | undefined): boolean => partition === undefined || (isOffset(partition) && partition < partitions);
  const placed = placeEvents(read.data.map(({ partition, ...event }) => (isIn(partition) ? { ...event, partition } : event)), partitions);
  /** The next offset of each partition. */
  const next = new Map<number, number>();
  const healed = objects(events).map((event, i) => {
    const written = read.data[i];
    const partition = placed[i]?.partition ?? 0;
    const own = isIn(written?.partition) ? event : without(event, 'partition');
    const free = next.get(partition) ?? 0;
    const offset = written?.offset ?? free;
    if (!isOffset(offset)) return own;
    next.set(partition, Math.max(offset, free) + 1);
    return offset < free ? without(own, 'offset') : own;
  });
  return healed.every((event, i) => event === events[i]) ? events : healed;
}

/** What a group has read, with a place for each partition and none past its end. */
function healGroup(group: JsonObject, ends: readonly number[]): JsonObject {
  const { committed, stopMs, backMs } = group;
  const isEarly = typeof stopMs === 'number' && typeof backMs === 'number' && backMs < stopMs;
  const { backMs: _back, ...stopped } = group;
  const own = isEarly ? stopped : group;
  if (!Array.isArray(committed) || !committed.every(isOffset)) return own;
  const fitted = ends.map((end, p) => Math.min(committed[p] ?? 0, end));
  const isRight = fitted.length === committed.length && fitted.every((value, p) => value === committed[p]);
  return isRight ? own : { ...own, committed: fitted };
}

/** One person changed the partitions or the events while another one placed an event or a group. */
export function healTopic(diagram: JsonObject): JsonObject {
  const named = withIdsApart(diagram, 'groups');
  const { partitions = 1, events = [], groups } = named;
  if (typeof partitions !== 'number' || !Number.isInteger(partitions) || partitions < 1 || partitions > DATA_LIMITS.partitions || !Array.isArray(events) || events.length > DATA_LIMITS.events) return named;
  const placed = healEvents(events, partitions);
  const moved = placed === events ? named : { ...named, events: placed };
  const read = TopicEventSchema.array().safeParse(placed);
  if (!read.success || !Array.isArray(groups)) return moved;
  const ends = endOffsets(placeEvents(read.data, partitions), partitions);
  const fitted = groups.map((group) => (typeof group === 'object' && group !== null && !Array.isArray(group) ? healGroup(group, ends) : group));
  return fitted.every((group, i) => group === groups[i]) ? moved : { ...moved, groups: fitted };
}
