import { z } from 'zod';
import { topicTexts } from 'oak-format/engine/i18n/topic.js';
import { takeId } from 'oak-format/engine/model/ids.js';
import type { Json, JsonObject } from 'oak-format/engine/model/model.js';
import { objects, str, takenBeside } from 'oak-format/engine/model/parts/common.js';
import { partitionsOf, settledTopic } from '../model/parts/topic.js';
import { TopicShape, checkTopic } from 'oak-format/engine/specs/topic-shape.js';
import { firstWrong } from './spec-check.js';
import { defineCommand, edited, refuse, type Command, type CommandResult } from './types.js';

const Text = z.string();
const Name = z.string().min(1);
const Index = z.number().int().min(0);
const Time = z.number().int().min(0).nullable().optional();
const Times = { paceMs: Time.describe('Milisegundos por evento.'), stopMs: Time.describe('Cuándo se apaga.'), backMs: Time.describe('Cuándo vuelve.') };

const TopicArgsSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('partitions'), count: z.number().int().optional(), keyName: Text.optional() }),
  z.object({ action: z.literal('add_event'), label: Name, key: Text.optional(), at: Index.optional() }),
  z.object({ action: z.literal('set_event'), index: Index, label: Name.optional(), key: Text.optional() }),
  z.object({ action: z.literal('delete_event'), index: Index }),
  z.object({ action: z.literal('add_group'), title: Name, id: Name.optional(), ...Times }),
  z.object({ action: z.literal('set_group'), index: Index, title: Text.optional(), ...Times }),
  z.object({ action: z.literal('delete_group'), index: Index }),
]);
type TopicArgs = z.infer<typeof TopicArgsSchema>;

const Form = z.object(TopicShape).superRefine(checkTopic);

const patched = (item: JsonObject, patch: Readonly<Record<string, Json | undefined>>): JsonObject => {
  const next = { ...item };
  for (const [key, value] of Object.entries(patch)) {
    if (value === null || value === '') delete next[key];
    else if (value !== undefined) next[key] = value;
  }
  return next;
};

type Made = { doc: JsonObject; summary: string; path?: string } | { refused: string };

function apply(doc: JsonObject, args: TopicArgs): Made {
  const t = topicTexts().edit;
  const events = objects(doc.events);
  const groups = objects(doc.groups);
  const partitions = partitionsOf(doc);
  const changed = (next: JsonObject, path?: string): Made => ({ doc: next, summary: t.changed, ...(path === undefined ? {} : { path }) });
  switch (args.action) {
    case 'partitions': {
      const named = args.keyName === undefined ? doc : patched(doc, { keyName: args.keyName });
      const count = args.count ?? partitions;
      if (count === partitions) return changed(named);
      return changed(settledTopic(named, count, events.map(({ partition: _partition, ...event }) => event)));
    }
    case 'add_event': {
      const at = Math.min(args.at ?? events.length, events.length);
      const event = patched({ label: args.label }, { key: args.key });
      return changed(settledTopic(doc, partitions, [...events.slice(0, at), event, ...events.slice(at)]), `events.${at}`);
    }
    case 'set_event': {
      const event = events[args.index];
      if (!event) return { refused: t.noEvent(args.index) };
      const next = patched(event, { label: args.label, key: args.key });
      if (args.key !== undefined && args.key !== str(event.key)) delete next.partition;
      if (next.key === event.key && next.partition === event.partition) return changed({ ...doc, events: events.map((other, i) => (i === args.index ? next : other)) });
      return changed(settledTopic(doc, partitions, events.map((other, i) => (i === args.index ? next : other))));
    }
    case 'delete_event':
      return events[args.index] ? changed(settledTopic(doc, partitions, events.filter((_, i) => i !== args.index))) : { refused: t.noEvent(args.index) };
    case 'add_group': {
      const id = args.id ?? takeId(args.title, takenBeside(doc, groups.map((group) => str(group.id))));
      const group = patched({ id }, { title: args.title === id ? undefined : args.title, paceMs: args.paceMs, stopMs: args.stopMs, backMs: args.backMs });
      return changed({ ...doc, groups: [...groups, group] }, `groups.${groups.length}`);
    }
    case 'set_group': {
      const group = groups[args.index];
      if (!group) return { refused: t.noGroup(args.index) };
      const next = patched(group, { title: args.title, paceMs: args.paceMs, stopMs: args.stopMs, backMs: args.backMs });
      return changed({ ...doc, groups: groups.map((other, i) => (i === args.index ? next : other)) });
    }
    case 'delete_group':
      return groups[args.index] ? changed({ ...doc, groups: groups.filter((_, i) => i !== args.index) }) : { refused: t.noGroup(args.index) };
  }
}

function run(doc: JsonObject, args: TopicArgs): CommandResult {
  const made = apply(doc, args);
  if ('refused' in made) return refuse(`topic_edit: ${made.refused}`);
  const wrong = firstWrong(Form, doc, made.doc);
  if (wrong !== undefined) return refuse(`topic_edit: ${wrong}`);
  return edited(doc, made.doc, made.path ? [made.path] : [], made.summary, made.path ? { kind: 'node', ids: [made.path] } : undefined);
}

export const topicEditCommand = defineCommand({
  name: 'topic_edit',
  title: 'Editar tema de eventos',
  description:
    'Edita un tema de eventos (type "topic"), un cambio por paso: partitions {count?, keyName?}; add_event {label, key?, at?}; set_event {index, label?, key?}; delete_event {index}; add_group {title, id?, paceMs?, stopMs?, backMs?}; set_group {index, title?, paceMs?, stopMs?, backMs?} (null quita un tiempo); delete_group {index}. Los índices cuentan desde 0. La partición y el offset salen solos de la clave.',
  args: TopicArgsSchema,
  toolShape: {
    action: z.enum(['partitions', 'add_event', 'set_event', 'delete_event', 'add_group', 'set_group', 'delete_group']).describe('Qué hacer.'),
    count: z.number().int().optional().describe('Cuántas particiones.'),
    keyName: Text.optional().describe('Qué es la clave: cliente.'),
    label: Name.optional(),
    key: Text.optional(),
    at: Index.optional(),
    index: Index.optional(),
    title: Text.optional(),
    id: Name.optional(),
    ...Times,
  },
  scope: 'diagram',
  types: ['topic'],
  run,
});

export const TOPIC_COMMANDS: readonly Command[] = [topicEditCommand];
