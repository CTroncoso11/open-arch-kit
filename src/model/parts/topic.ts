import { modelTexts } from 'oak-format/engine/i18n/model.js';
import { endOffsets, placeEvents } from 'oak-format/engine/model/data/topic/place.js';
import { DATA_LIMITS, type TopicEvent } from 'oak-format/engine/model/data/types.js';
import { takeId } from 'oak-format/engine/model/ids.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { objectAt, removeAll } from 'oak-format/engine/model/path.js';
import { duplicateAfter, idProblem, insertNear, objects, str, takenBeside } from 'oak-format/engine/model/parts/common.js';
import type { PartDescriptor, PartEdit } from 'oak-format/engine/model/parts/types.js';

const PART_PATH = /^(events|groups)\.\d+$/;

/** An event of the file, to know its partition and its offset. */
export const eventOf = (item: JsonObject): TopicEvent => ({
  label: str(item.label),
  ...(typeof item.key === 'string' ? { key: item.key } : {}),
  ...(typeof item.partition === 'number' ? { partition: item.partition } : {}),
  ...(typeof item.offset === 'number' ? { offset: item.offset } : {}),
});

export const partitionsOf = (doc: JsonObject): number => (typeof doc.partitions === 'number' ? doc.partitions : 1);

/**
 * After a change of events or partitions: offsets are counted again, a partition that no longer exists is left to the
 * key, and no group has read past the end of a partition.
 */
export function settledTopic(doc: JsonObject, partitions: number, events: readonly JsonObject[]): JsonObject {
  const kept = events.map(({ offset: _offset, ...event }) => {
    if (typeof event.partition !== 'number' || event.partition < partitions) return event;
    const { partition: _partition, ...rest } = event;
    return rest;
  });
  const ends = endOffsets(placeEvents(kept.map(eventOf), partitions), partitions);
  const groups = objects(doc.groups).map((group) => {
    const read = group.committed;
    return Array.isArray(read) ? { ...group, committed: ends.map((end, p) => Math.min(end, Number(read[p] ?? 0))) } : group;
  });
  return { ...doc, partitions, events: kept, ...(groups.length > 0 ? { groups } : {}) };
}

const settled = (doc: JsonObject): JsonObject => settledTopic(doc, partitionsOf(doc), objects(doc.events));

/** A name for a new group that no other one has: `Grupo 2`. */
export function freshGroupTitle(doc: JsonObject): string {
  const base = modelTexts().topic.group;
  const groups = objects(doc.groups);
  const taken = new Set(groups.flatMap(({ id, title }) => [str(id), str(title)]));
  let n = groups.length + 1;
  while (taken.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

const groupIds = (doc: JsonObject): string[] => objects(doc.groups).map(({ id }) => str(id));
const isPart = (doc: JsonObject, path: string): boolean => PART_PATH.test(path) && objectAt(doc, path) !== undefined;
const isEvent = (path: string): boolean => path.startsWith('events.');
const hasRoom = (doc: JsonObject, extra: number): boolean => objects(doc.events).length <= DATA_LIMITS.events - extra && objects(doc.groups).length <= DATA_LIMITS.groups;

function add(doc: JsonObject, key: string, selected: readonly string[]): PartEdit | undefined {
  if (key === 'event') {
    if (!hasRoom(doc, 1)) return undefined;
    const near = selected.find((path) => isEvent(path) && isPart(doc, path));
    const before = near === undefined ? objects(doc.events).at(-1) : objectAt(doc, near);
    const made = insertNear({ ...doc, events: objects(doc.events) }, 'events', near, { label: modelTexts().topic.newEvent, ...(typeof before?.key === 'string' ? { key: before.key } : {}) });
    return made && { ...made, doc: settled(made.doc) };
  }
  if (key !== 'group' || groupIds(doc).length >= DATA_LIMITS.groups) return undefined;
  const title = freshGroupTitle(doc);
  return insertNear({ ...doc, groups: objects(doc.groups) }, 'groups', selected.find((path) => !isEvent(path) && isPart(doc, path)), { id: takeId(title, takenBeside(doc, groupIds(doc))), title });
}

export const topic: PartDescriptor = {
  kind: 'topic',
  role: (doc, path) => (path === '' ? 'root' : !isPart(doc, path) ? undefined : isEvent(path) ? 'event' : 'group'),
  name: (doc, path) => {
    const item = objectAt(doc, path);
    return str(item?.label) || str(item?.title) || str(item?.id);
  },
  get palette() {
    const t = modelTexts().topic;
    return [
      { key: 'event', label: t.event, thumb: 'topic-event' as const },
      { key: 'group', label: t.group, thumb: 'topic-group' as const },
    ];
  },
  add,
  remove: (doc, paths) => {
    const own = paths.filter((path) => isPart(doc, path));
    return own.length === 0 ? doc : settled(removeAll(doc, own));
  },
  duplicate: (doc, paths) => {
    const own = paths.filter((path) => isPart(doc, path));
    const made = duplicateAfter(doc, own, (copy, draft) => {
      if (copy.id === undefined) return;
      copy.id = takeId(str(copy.id), takenBeside(draft, groupIds(draft)));
      if (typeof copy.title === 'string') copy.title = modelTexts().parts.copy(copy.title);
    });
    return made && hasRoom(made.doc, 0) ? { ...made, doc: settled(made.doc) } : undefined;
  },
  rename: (doc, path, key, next) => {
    const group = PART_PATH.test(path) && !isEvent(path) ? objectAt(doc, path) : undefined;
    if (!group || key !== 'id') return doc;
    return idProblem(next, str(group.id), groupIds(doc)) ?? { ...doc, groups: objects(doc.groups).map((item) => (item.id === group.id ? { ...item, id: next } : item)) };
  },
  refs: () => [],
};
