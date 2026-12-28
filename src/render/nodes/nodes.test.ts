import { describe, expect, it } from 'vitest';
import { CATALOG, catalogFor } from 'oak-format/engine/model/catalog.js';
import { GRAPHS } from 'oak-format/engine/model/graph.js';
import { DRAW_LANGS } from 'oak-format/engine/model/kinds.js';
import type { JsonObject, VisualKind } from 'oak-format/engine/model/model.js';
import { resolveLook } from 'oak-format/engine/model/look/resolve.js';
import { shapeKind } from 'oak-format/engine/model/shapes.js';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import { drawNodeAlone, drawShapeAlone } from './index.js';

const KINDS = Object.keys(GRAPHS) as VisualKind[];
const EDGES: Record<VisualKind, string> = { flow: 'edges', architecture: 'edges', er: 'relations', class: 'relations', state: 'transitions' };
const LOOKS: JsonObject[] = [{}, { status: 'prop' }, { status: 'exist', font: 'mono', fontSize: 14 }, { fill: '#224466', stroke: '#112233', align: 'right' }, { shadow: 'soft', rotate: 30 }];
const SHAPE_LOOKS: JsonObject[] = [{}, { color: 'red', weight: 'thick' }, { color: '#c33c00', weight: 5, line: 'dotted' }, { weight: 1.5, line: 'solid', opacity: 0.4 }];
/** Drawn after the first answer of the server: the icon files are there. */
const BY_THE_SERVER = new Set(['arrow', 'icon']);

describe('an element drawn alone is the one of the whole drawing', () => {
  it.each(KINDS)('for every %s element of the catalogue', async (kind) => {
    for (const entry of catalogFor(kind)) {
      const made = GRAPHS[kind].place(entry.item, new Set());
      if (made?.into !== 'node' || made.pin !== made.obj.id || made.obj.icon !== undefined || made.obj.tech !== undefined) continue;
      for (const look of LOOKS) {
        for (const lang of DRAW_LANGS) {
          const node = { ...made.obj, ...look };
          const doc: JsonObject = { type: kind, lang, [GRAPHS[kind].nodes]: [node], [EDGES[kind]]: [], positions: { [made.pin]: { x: 40, y: 24 } } };
          const { svg } = await renderDiagram(parseDiagram(doc));
          const inner = drawNodeAlone(resolveLook(doc), made.pin)?.markup.replace(/^<g style="--n[^>]*>(.*)<\/g>$/s, '$1');
          expect(inner, entry.id).toBeTruthy();
          expect(svg, `${entry.id} ${lang} ${JSON.stringify(look)}`).toContain(inner);
        }
      }
    }
  });

  it.each(['theme', 'brand'])('with the tile of its icon, when it has one (icons in %s colours)', async (iconColor) => {
    for (const icon of ['db', 'si:postgresql', 'cloud:gcp-cloudrun', 'aws4:lambda']) {
      const node: JsonObject = { id: 'n', title: 'N', icon };
      const doc: JsonObject = { type: 'architecture', iconColor, nodes: [node], edges: [], positions: { n: { x: 40, y: 24 } } };
      const { svg } = await renderDiagram(parseDiagram(doc));
      expect(svg.replace(/<use [^>]*>/g, ''), icon).toContain(drawNodeAlone(resolveLook(doc), 'n')?.markup);
    }
  });

  it('for the free shapes', async () => {
    let checked = 0;
    for (const entry of CATALOG.filter((e) => e.kind === 'free')) {
      const fields = entry.create?.fields;
      if (!fields || BY_THE_SERVER.has(shapeKind(fields))) continue;
      for (const look of SHAPE_LOOKS) {
        const doc: JsonObject = { type: 'flow', nodes: [{ id: 'n' }], edges: [], shapes: [{ ...fields, ...look, id: 's', x: 400, y: 8 }] };
        const { svg } = await renderDiagram(parseDiagram(doc));
        const shape = drawShapeAlone(resolveLook(doc), 's');
        const open = /<g class="(oak-shape [^"]*)"[^>]*?(?: style="([^"]*)")?>/.exec(svg);
        const id = `${entry.id} ${JSON.stringify(look)}`;
        expect(svg, id).toContain(shape?.markup);
        expect(shape?.look, id).toEqual({ cls: open?.[1], style: open?.[2] ?? '' });
      }
      checked++;
    }
    expect(checked).toBeGreaterThan(20);
  });
});