import { describe, expect, it } from 'vitest';
import { runCommand } from '../../commands/run.js';
import type { CommandCtx } from '../../commands/types.js';
import { ShapeSchema } from 'oak-format/engine/specs/common.js';
import { checkEntries } from 'oak-format/engine/test-utils/catalog-conformance.js';
import { findShape } from 'oak-format/engine/model/shapes.js';
import { ADVANCED_ENTRIES } from 'oak-format/engine/model/catalog/advanced.js';

const CTX: CommandCtx = { boxes: {}, now: '2026-12-19T10:00:00.000Z', author: { name: 'Agente', agent: true } };

const IDS = [
  'adv-table-2x2',
  'adv-table-3x3',
  'adv-table-header',
  'adv-list',
  'adv-list-numbered',
  'adv-list-bullet',
  'adv-container',
  'adv-container-header',
  'adv-partial-rect-left',
  'adv-partial-rect-top-bottom',
];

describe('advanced catalog entries', () => {
  it('has the complete unique set in the advanced family and passes the catalog rules', () => {
    const ids = ADVANCED_ENTRIES.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(IDS);
    for (const entry of ADVANCED_ENTRIES) {
      expect(entry.kind, entry.id).toBe('free');
      expect(entry.family, entry.id).toBe('advanced');
      expect(entry.label.trim().length, entry.id).toBeGreaterThan(0);
    }
    expect(() => checkEntries(ADVANCED_ENTRIES, ['adv-'])).not.toThrow();
  });

  it('creates valid shapes accepted by ShapeSchema with every widget field', () => {
    for (const entry of ADVANCED_ENTRIES) {
      const fields = entry.create?.fields;
      if (!fields) throw new Error(`${entry.id}: sin campos`);
      const parsed = ShapeSchema.safeParse({ id: entry.id, x: 0, y: 0, width: entry.size.w, height: entry.size.h, ...fields });
      expect(parsed.success, entry.id).toBe(true);
      const kind = fields.kind;
      if (kind === 'table' || kind === 'list') {
        expect(Array.isArray(fields.rows), entry.id).toBe(true);
        expect(typeof fields.header, entry.id).toBe('boolean');
      }
      if (kind === 'list') expect(fields.listStyle, entry.id).toBeDefined();
      if (kind === 'partial-rect') expect(Array.isArray(fields.sides), entry.id).toBe(true);
    }
  });

  it('carries the Spanish and English search keywords', () => {
    const keywords = (id: string): readonly string[] => ADVANCED_ENTRIES.find((entry) => entry.id === id)?.keywords ?? [];
    for (const id of ['adv-table-2x2', 'adv-table-3x3', 'adv-table-header']) {
      expect(keywords(id)).toEqual(expect.arrayContaining(['tabla', 'table']));
    }
    for (const id of ['adv-list', 'adv-list-numbered', 'adv-list-bullet']) {
      expect(keywords(id)).toEqual(expect.arrayContaining(['lista', 'list']));
    }
    for (const id of ['adv-container', 'adv-container-header']) {
      expect(keywords(id)).toEqual(expect.arrayContaining(['contenedor', 'container']));
    }
  });

  it('creates adv-table-3x3 through add_node in the command core', () => {
    const flow = { type: 'flow', nodes: [{ id: 'a', label: 'A' }], edges: [] };
    const result = runCommand(flow, { name: 'add_node', args: { shape: 'adv-table-3x3', x: 20, y: 30 } }, CTX);
    if (result.refused) throw new Error(result.refused);
    if (!result.doc) throw new Error('sin documento');
    const shape = findShape(result.doc, result.touched[0] ?? '');
    expect(shape).toBeDefined();
    expect(shape).toMatchObject({ kind: 'table', x: 20, y: 30, header: false });
    const rows = shape?.rows;
    expect(Array.isArray(rows) ? rows.length : 0).toBe(3);
    expect(ShapeSchema.safeParse(shape).success).toBe(true);
  });
});
