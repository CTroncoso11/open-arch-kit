import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { SANKEY_LIMITS, sankey } from 'oak-format/engine/model/parts/sankey.js';
import { topic } from './topic.js';

const FLOW: JsonObject = { type: 'sankey', nodes: [{ id: 'a', title: 'Visitas' }], links: [{ from: 'a', to: 'b', value: 3 }, { from: 'b', to: 'c', value: 2 }] };

describe('sankey parts', () => {
  it('knows the nodes that only a link names', () => {
    expect([sankey.role(FLOW, ''), sankey.role(FLOW, 'nodes.0'), sankey.role(FLOW, 'b'), sankey.role(FLOW, 'a'), sankey.role(FLOW, 'nodes.1'), sankey.role(FLOW, '__proto__')]).toEqual(['root', 'node', 'node', undefined, undefined, undefined]);
    expect([sankey.name(FLOW, 'nodes.0'), sankey.name(FLOW, 'b')]).toEqual(['Visitas', 'b']);
    expect([sankey.isNamedOnly?.(FLOW, 'b'), sankey.isNamedOnly?.(FLOW, 'nodes.0')]).toEqual([true, false]);
  });

  it('adds a node joined to the selected one, or two ends to an empty flow', () => {
    const made = sankey.add(FLOW, 'node', ['b']);
    expect(made?.doc.links).toHaveLength(3);
    expect(made?.paths).toEqual(['nodes.1']);
    expect((made?.doc.links as JsonObject[])[2]).toMatchObject({ from: 'b' });
    const first = sankey.add({ type: 'sankey', nodes: [], links: [] }, 'node', []);
    expect(first?.doc).toMatchObject({ nodes: [{ title: 'Nodo 1' }, { title: 'Nodo 2' }], links: [{ value: 10 }] });
  });

  it('removes a node with its links, and renames it everywhere', () => {
    expect(sankey.remove(FLOW, ['b'])).toEqual({ ...FLOW, links: [] });
    expect(sankey.rename(FLOW, 'b', 'id', 'x')).toMatchObject({ nodes: [{ id: 'a' }], links: [{ from: 'a', to: 'x' }, { from: 'x', to: 'c' }] });
    expect(sankey.rename(FLOW, 'b', 'id', 'a')).toBeTypeOf('string');
  });

  it('leaves the nodes of a table alone, and keeps the limit', () => {
    const read: JsonObject = { type: 'sankey', data: { from: 't', steps: ['x', 'y'] }, nodes: [{ id: 'a', color: 'red' }] };
    expect([sankey.add(read, 'node', []), sankey.remove(read, ['nodes.0'])]).toEqual([undefined, read]);
    const full: JsonObject = { type: 'sankey', nodes: Array.from({ length: SANKEY_LIMITS.nodes }, (_, i) => ({ id: `n${i}` })), links: [] };
    expect(sankey.add(full, 'node', [])).toBeUndefined();
  });
});

describe('topic parts', () => {
  const TOPIC: JsonObject = { type: 'topic', partitions: 1, events: [{ label: 'uno', key: 'Ana' }, { label: 'dos', key: 'Ana' }], groups: [{ id: 'correo', title: 'Correo', committed: [2] }] };

  it('adds an event after the selected one with its key, and a group', () => {
    const event = topic.add(TOPIC, 'event', ['events.0']);
    expect(event?.paths).toEqual(['events.1']);
    expect(event?.doc.events).toEqual([{ label: 'uno', key: 'Ana' }, { label: 'evento', key: 'Ana' }, { label: 'dos', key: 'Ana' }]);
    expect(topic.add(TOPIC, 'group', [])?.doc.groups).toMatchObject([{ id: 'correo' }, { title: 'Grupo 2' }]);
    expect(topic.add({ type: 'topic', groups: [{ id: 'grupo' }] }, 'group', [])?.doc.groups).toMatchObject([{ id: 'grupo' }, { id: 'grupo-2' }]);
  });

  it('no group has read past the end after an event is deleted', () => {
    expect(topic.remove(TOPIC, ['events.1'])).toMatchObject({ events: [{ label: 'uno' }], groups: [{ committed: [1] }] });
  });

  it('copies a group with an id of its own, and renames it', () => {
    expect(topic.duplicate(TOPIC, ['groups.0'])?.doc.groups).toMatchObject([{ id: 'correo' }, { id: 'correo-2', title: 'Correo (copia)' }]);
    expect(topic.rename(TOPIC, 'groups.0', 'id', 'sms')).toMatchObject({ groups: [{ id: 'sms' }] });
    expect(topic.role(TOPIC, 'groups.4')).toBeUndefined();
  });
});
