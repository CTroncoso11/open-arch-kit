import { describe, expect, it } from 'vitest';
import { runCommand } from '../../commands/run.js';
import type { CommandCtx, CommandResult } from '../../commands/types.js';
import { markerGlyph } from 'oak-format/engine/render/markers.js';
import { renderShapes } from 'oak-format/engine/render/overlay.js';
import { ShapeSchema } from 'oak-format/engine/specs/common.js';
import { checkEntries } from 'oak-format/engine/test-utils/catalog-conformance.js';
import { edgePreset, edgePresetsFor, getAt, type JsonObject } from '../index.js';
import { CONNECTOR_EDGE_PRESETS, CONNECTOR_ENTRIES } from 'oak-format/engine/model/catalog/connectors.js';

const CTX: CommandCtx = { boxes: {}, now: '2026-12-19T10:00:00.000Z', author: { name: 'Agente', agent: true } };

const run = (doc: JsonObject, name: string, args: unknown): CommandResult => runCommand(doc, { name, args }, CTX);

function changed(r: CommandResult): JsonObject {
  if (r.refused !== undefined) throw new Error(r.refused);
  if (!r.doc) throw new Error(`sin cambios: ${r.summary}`);
  return r.doc;
}

const PRESETS: readonly { id: string; label: string; start: string; end: string }[] = [
  { id: 'er-1-1', label: 'Relación 1:1', start: 'cf-one', end: 'cf-one' },
  { id: 'er-1-n', label: 'Relación 1:N', start: 'cf-one', end: 'cf-many' },
  { id: 'er-n-n', label: 'Relación N:N', start: 'cf-many', end: 'cf-many' },
  { id: 'er-1-0n', label: 'Relación 1:0..N', start: 'cf-one', end: 'cf-zero-many' },
  { id: 'er-01-0n', label: 'Relación 0..1:0..N', start: 'cf-zero-one', end: 'cf-zero-many' },
];

const KEYWORDS = ['er', 'cardinalidad', 'pata de gallo', 'crow', '1:n'];

describe('connector catalog', () => {
  checkEntries(CONNECTOR_ENTRIES, ['conn-']);

  it('uses unique ids and Spanish labels for entries and presets', () => {
    expect(CONNECTOR_EDGE_PRESETS.map((p) => p.id).sort()).toEqual(PRESETS.map((p) => p.id).sort());
    expect(new Set(CONNECTOR_EDGE_PRESETS.map((p) => p.id)).size).toBe(CONNECTOR_EDGE_PRESETS.length);
    expect(CONNECTOR_ENTRIES.map((e) => e.id).sort()).toEqual(PRESETS.map((p) => `conn-${p.id}`).sort());
    expect(new Set(CONNECTOR_ENTRIES.map((e) => e.id)).size).toBe(CONNECTOR_ENTRIES.length);
    for (const p of PRESETS) {
      expect(edgePreset(p.id)?.label, p.id).toBe(p.label);
      expect(edgePreset(p.id)?.label, p.id).toMatch(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/);
    }
    for (const entry of CONNECTOR_ENTRIES) {
      expect(entry.label).toMatch(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/);
      expect(entry.family).toBe('arrows');
      expect(entry.kind).toBe('free');
    }
  });

  it('defines the crow-foot presets with solid lines and search keywords', () => {
    for (const p of PRESETS) {
      const preset = edgePreset(p.id);
      expect(preset, p.id).toBeDefined();
      expect(preset?.family, p.id).toBe('general');
      expect(preset?.edge, p.id).toEqual({ start: p.start, end: p.end, line: 'solid' });
      for (const keyword of KEYWORDS) expect(preset?.keywords, `${p.id}: ${keyword}`).toContain(keyword);
      const entry = CONNECTOR_ENTRIES.find((e) => e.id === `conn-${p.id}`);
      expect(entry?.geometry, p.id).toBe('line');
      expect(entry?.params, p.id).toEqual({ start: p.start, end: p.end });
      expect(entry?.create?.fields, p.id).toEqual({ kind: 'arrow', start: p.start, end: p.end });
      expect(entry?.size, p.id).toEqual({ w: 160, h: 0 });
      for (const keyword of KEYWORDS) expect(entry?.keywords, `conn-${p.id}: ${keyword}`).toContain(keyword);
    }
  });

  it('resolves the presets in flow, architecture and state diagrams', () => {
    for (const kind of ['flow', 'architecture', 'state'] as const) {
      const ids = edgePresetsFor(kind).map((p) => p.id);
      for (const p of PRESETS) expect(ids, `${kind}: ${p.id}`).toContain(p.id);
    }
  });

  it('applies the er-1-n preset through the connect command', () => {
    const flow: JsonObject = { type: 'flow', nodes: [{ id: 'a' }, { id: 'b' }], edges: [] };
    const doc = changed(run(flow, 'connect', { from: 'a', to: 'b', preset: 'er-1-n' }));
    expect(getAt(doc, 'edges.0')).toEqual({ from: 'a', to: 'b', start: 'cf-one', end: 'cf-many', line: 'solid' });
  });

  it('creates a free connector in sequence and mindmap documents', () => {
    const seq: JsonObject = { type: 'sequence', title: 'S', participants: [], steps: [] };
    const withSeq = changed(run(seq, 'add_node', { shape: 'conn-er-n-n', label: 'N:N', x: 20, y: 30 }));
    expect(getAt(withSeq, 'shapes.0')).toMatchObject({
      kind: 'arrow',
      start: 'cf-many',
      end: 'cf-many',
      x: 20,
      y: 30,
      x2: 180,
      y2: 30,
      text: 'N:N',
    });
    const mindmap: JsonObject = { type: 'mindmap', title: 'M', root: { id: 'r', label: 'Raíz' }, shapes: [] };
    const withMindmap = changed(run(mindmap, 'add_node', { shape: 'conn-er-1-n', x: 5, y: 8 }));
    expect(getAt(withMindmap, 'shapes.0')).toMatchObject({
      kind: 'arrow',
      start: 'cf-one',
      end: 'cf-many',
      x: 5,
      y: 8,
      x2: 165,
      y2: 8,
    });
  });

  it('renders every free connector entry through renderShapes with cf markers', () => {
    for (const entry of CONNECTOR_ENTRIES) {
      const fields = entry.create?.fields ?? {};
      const shape = ShapeSchema.parse({ id: entry.id, x: 0, y: 0, x2: 160, y2: 0, ...fields });
      const { svg, bounds } = renderShapes([shape]);
      expect(bounds, entry.id).toBeDefined();
      expect(svg, entry.id).toContain('class="oak-shapes"');
      expect(svg, entry.id).toContain(`marker-start="url(#shm-${shape.start}-base)"`);
      expect(svg, entry.id).toContain(`marker-end="url(#shm-${shape.end}-base)"`);
      const start = markerGlyph(shape.start ?? 'none');
      const end = markerGlyph(shape.end ?? 'none');
      expect(start, entry.id).toBeDefined();
      expect(end, entry.id).toBeDefined();
      expect(svg, entry.id).toContain(start!.body);
      expect(svg, entry.id).toContain(end!.body);
      if (shape.start === 'cf-zero-many' || shape.end === 'cf-zero-many') expect(svg, entry.id).toContain('oak-mk-ring');
    }
  });
});
