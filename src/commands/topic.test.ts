import { describe, expect, it } from 'vitest';
import type { JsonObject } from '../model/index.js';
import { runCommand } from './run.js';

const CTX = { boxes: {}, now: '2026-12-26T00:00:00.000Z', author: { name: 'a', agent: true } };
const TOPIC: JsonObject = {
  type: 'topic',
  format: 3,
  id: 'pedidos',
  partitions: 2,
  events: [{ label: 'a', partition: 1, offset: 0 }, { label: 'b', partition: 1, offset: 1 }],
  groups: [{ id: 'correo', committed: [0, 2] }],
};
const run = (args: JsonObject) => runCommand(TOPIC, { name: 'topic_edit', args }, CTX);

describe('topic_edit', () => {
  it('counts offsets again and keeps no group past the end after a delete', () => {
    expect(run({ action: 'delete_event', index: 0 }).doc).toMatchObject({ events: [{ label: 'b', partition: 1 }], groups: [{ committed: [0, 1] }] });
  });

  it('leaves the partition of each event to its key when the partitions change', () => {
    const made = run({ action: 'partitions', count: 1 });
    expect(made.doc?.events).toEqual([{ label: 'a' }, { label: 'b' }]);
    expect(made.refused).toBeUndefined();
  });

  it('adds a group with an id from its name and takes a time off with null', () => {
    expect(run({ action: 'add_group', title: 'Reportes', paceMs: 1500 }).doc?.groups).toMatchObject([{}, { id: 'reportes', title: 'Reportes', paceMs: 1500 }]);
  });

  it('refuses too many partitions', () => {
    expect(run({ action: 'partitions', count: 13 }).refused).toBeTruthy();
  });
});
