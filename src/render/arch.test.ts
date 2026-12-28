import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { writeIconLibFixture } from '../test-utils/icon-lib-fixture.js';
import { useIconLibsDir } from 'oak-format/engine/icon-libs.js';
import { EDGE_LABEL } from 'oak-format/engine/svg.js';
import { ArchSpecSchema, type ArchNode, type ArchSpec, type ArchZone, type EdgeKind } from 'oak-format/engine/types.js';
import { renderArch } from 'oak-format/engine/render/arch.js';
import type { Box } from 'oak-format/engine/render/geometry.js';
import { routeFromContext } from 'oak-format/engine/render/route.js';
import { boxesOf, contains, count, drawnEdges, example, isOrthogonal, onBorder, overlappingPairs, routeMeta, svgFrame } from 'oak-format/engine/render/test-helpers.js';

const spec = (input: unknown): ArchSpec => ArchSpecSchema.parse(input);
const EXAMPLES = ['arch', 'aws', 'repository-map'] as const;

interface Placement {
  zone: ArchZone;
  parent: string | undefined;
}

function placements(zones: ArchZone[], parent?: string): Placement[] {
  return zones.flatMap((zone) => [{ zone, parent }, ...placements(zone.zones, zone.id)]);
}

const allNodes = (s: ArchSpec): ArchNode[] => [...s.nodes, ...placements(s.zones).flatMap((p) => p.zone.nodes)];
const nodeIds = (s: ArchSpec): string[] => allNodes(s).map((n) => n.id);

describe.each(EXAMPLES)('renderArch(examples/%s.json)', (name) => {
  const s = spec(example(name));

  it('draws every node and zone once', async () => {
    const out = await renderArch(s);
    expect(out.svg).toContain('data-oak="architecture"');
    expect([...boxesOf(out.svg, 'oak-node').keys()].sort()).toEqual(nodeIds(s).sort());
    expect([...boxesOf(out.svg, 'oak-zone').keys()].sort()).toEqual(placements(s.zones).map((p) => p.zone.id).sort());
    expect(count(out.svg, /<g class="oak-edge"/g)).toBe(s.edges.length);
  });

  it('lays nodes out apart and inside their zones, and nested zones inside their parents (pins dropped: they are the author’s choice)', async () => {
    const out = await renderArch({ ...s, positions: undefined });
    const nodes = boxesOf(out.svg, 'oak-node');
    const zones = boxesOf(out.svg, 'oak-zone');
    expect(overlappingPairs(nodes)).toEqual([]);
    for (const { zone, parent } of placements(s.zones)) {
      const zb = zones.get(zone.id) as Box;
      for (const n of zone.nodes) expect(contains(zb, nodes.get(n.id) as Box), `${n.id} in ${zone.id}`).toBe(true);
      if (parent) expect(contains(zones.get(parent) as Box, zb), `${zone.id} in ${parent}`).toBe(true);
      const siblings = new Map(placements(s.zones).filter((p) => p.parent === parent).map((p) => [p.zone.id, zones.get(p.zone.id) as Box]));
      expect(overlappingPairs(siblings)).toEqual([]);
    }
    for (const n of s.nodes) for (const zb of zones.values()) expect(contains(zb, nodes.get(n.id) as Box)).toBe(false);
  });

  it('starts and ends every edge on its node borders', async () => {
    const out = await renderArch(s);
    const nodes = boxesOf(out.svg, 'oak-node');
    const ends = drawnEdges(out.svg);
    expect(ends).toHaveLength(s.edges.length);
    for (const { index, start, end } of ends) {
      const e = s.edges[index];
      if (!e) continue;
      expect(onBorder(start, nodes.get(e.from) as Box, 2), `${e.from} → ${e.to} start`).toBe(true);
      expect(onBorder(end, nodes.get(e.to) as Box, 2), `${e.from} → ${e.to} end`).toBe(true);
    }
  });

  it('matches the svg size to its viewBox and embeds route metadata', async () => {
    const out = await renderArch(s);
    const frame = svgFrame(out.svg);
    expect(frame.width).toBe(frame.viewBox[2]);
    expect(frame.height).toBe(frame.viewBox[3]);
    expect(out.width).toBeGreaterThan(0);
    const ctx = routeMeta(out.svg);
    expect(Object.keys(ctx?.leaves ?? {}).sort()).toEqual(nodeIds(s).sort());
  });

  it('lists in the legend only the edge kinds and variants in use', async () => {
    const out = await renderArch(s);
    const kinds = new Set(s.edges.map((e) => e.kind));
    for (const [kind, label] of Object.entries(EDGE_LABEL)) expect(out.legend.includes(label), kind).toBe(kinds.has(kind as EdgeKind));
    const variants = new Set(allNodes(s).map((n) => n.variant));
    expect(out.legend.includes('Externo')).toBe(variants.has('ext'));
    expect(out.legend.includes('Elemento propuesto')).toBe(variants.has('prop'));
  });
});

describe('renderArch', () => {
  const base = {
    type: 'architecture',
    nodes: [
      { id: 'a', title: 'A', status: 'exist' },
      { id: 'b', title: 'B', variant: 'risk', status: 'risk' },
    ],
    zones: [{ id: 'z', title: 'Zona', nodes: [{ id: 'c', title: 'C', box3d: true }] }],
    edges: [
      { from: 'a', to: 'b', label: 'HTTP' },
      { from: 'b', to: 'c', kind: 'async' },
    ],
  };

  it('draws status tags and variant classes', async () => {
    const out = await renderArch(spec(base));
    expect(out.svg).toContain('class="tg-exist"');
    expect(out.svg).toContain('class="tg-risk"');
    expect(out.svg).toMatch(/data-id="b"[^>]*><rect class="n-risk"/);
    expect(out.legend).toContain('Riesgo');
    expect(out.legend).toContain('Mensaje asíncrono');
    expect(out.legend).not.toContain('Externo');
  });

  it('reserves room for the 3D depth of box3d nodes', async () => {
    const flat = boxesOf((await renderArch(spec({ ...base, zones: [{ id: 'z', title: 'Zona', nodes: [{ id: 'c', title: 'C' }] }] }))).svg, 'oak-node');
    const deep = boxesOf((await renderArch(spec(base))).svg, 'oak-node');
    expect((deep.get('c')?.width ?? 0) - (flat.get('c')?.width ?? 0)).toBe(8);
    expect((deep.get('c')?.height ?? 0) - (flat.get('c')?.height ?? 0)).toBe(8);
  });

  it('keeps an empty zone wide enough for its title', async () => {
    const out = await renderArch(spec({ ...base, zones: [...base.zones, { id: 'empty', title: 'Una zona vacía con título largo' }] }));
    const zone = boxesOf(out.svg, 'oak-zone').get('empty');
    expect(zone?.width).toBeGreaterThan(150);
    expect(out.svg).not.toContain('data-id="empty__empty"');
  });

  it('keeps pinned positions and routes edges orthogonally from the metadata', async () => {
    const out = await renderArch(spec({ ...base, positions: { a: { x: 0, y: 400 }, c: { x: 600, y: 0 } } }));
    const nodes = boxesOf(out.svg, 'oak-node');
    expect(nodes.get('a')).toMatchObject({ x: 0, y: 400 });
    expect(nodes.get('c')).toMatchObject({ x: 600, y: 0 });
    expect(contains(boxesOf(out.svg, 'oak-zone').get('z') as Box, nodes.get('c') as Box)).toBe(true);
    const ctx = routeMeta(out.svg);
    expect(ctx).toBeDefined();
    if (!ctx) return;
    for (const e of routeFromContext(ctx).values()) expect(isOrthogonal(e.points)).toBe(true);
  });

  it('uses w over width and keeps box3d depth inside the data box', async () => {
    const widthAlias = await renderArch(spec({ type: 'architecture', nodes: [{ id: 'a', title: 'A', width: 260 }], edges: [] }));
    const wAlias = await renderArch(spec({ type: 'architecture', nodes: [{ id: 'a', title: 'A', w: 260 }], edges: [] }));
    expect(boxesOf(widthAlias.svg, 'oak-node').get('a')?.width).toBe(260);
    expect(boxesOf(wAlias.svg, 'oak-node').get('a')?.width).toBe(260);
    const both = await renderArch(spec({ type: 'architecture', nodes: [{ id: 'a', title: 'A', width: 200, w: 320 }], edges: [] }));
    expect(boxesOf(both.svg, 'oak-node').get('a')?.width).toBe(320);
    const deep = await renderArch(spec({ type: 'architecture', nodes: [{ id: 'c', title: 'C', box3d: true, w: 320, h: 160 }], edges: [] }));
    expect(boxesOf(deep.svg, 'oak-node').get('c')).toMatchObject({ width: 320, height: 160 });
    const group = /<g class="oak-node" data-id="c"[^>]*>([\s\S]*?)<\/g>/.exec(deep.svg)?.[1] ?? '';
    expect(group.match(/\bdata-body(?=[\s/>])/g)?.length).toBe(1);
    expect(group).toContain('<path class="oak-body" data-body d="M');
  });

  it('draws C4 kinds with their classes and boundary zones with the boundary geometry', async () => {
    const c4 = await renderArch(
      spec({
        type: 'architecture',
        nodes: [
          { id: 'person', kind: 'person', title: 'Persona', stereotype: 'persona', lines: ['Usa el sistema'] },
          { id: 'extp', kind: 'external-person', title: 'Persona externa' },
          { id: 'sys', kind: 'system', title: 'Sistema', box3d: true },
          { id: 'exts', kind: 'external-system', title: 'Sistema externo' },
          { id: 'cont', kind: 'container', title: 'Contenedor' },
          { id: 'db', kind: 'database', title: 'Base de datos' },
          { id: 'comp', kind: 'component', title: 'Componente' },
        ],
        zones: [{ id: 'z', title: 'Límite', kind: 'boundary', nodes: [] }],
        edges: [],
      }),
    );
    for (const cls of ['c4-person', 'c4-ext-person', 'c4-system', 'c4-ext-system', 'c4-container', 'c4-component', 'c4-boundary']) {
      expect(c4.svg, cls).toContain(cls);
    }
    expect(c4.svg).toContain('[persona]');
    expect(c4.svg).toContain('Usa el sistema');
    for (const id of ['person', 'extp', 'sys', 'exts', 'cont', 'db', 'comp']) {
      const group = new RegExp(`<g class="oak-node" data-id="${id}"[^>]*>([\\s\\S]*?)<\\/g>`).exec(c4.svg)?.[1] ?? '';
      expect(group.match(/\bdata-body(?=[\s/>])/g)?.length, id).toBe(1);
    }
    const person = /<g class="oak-node" data-id="person"[^>]*>([\s\S]*?)<\/g>/.exec(c4.svg)?.[1] ?? '';
    expect(person).toMatch(/<path class="c4-person"[^>]*data-body/);
    expect(person).not.toContain('<ellipse');
    const sys = /<g class="oak-node" data-id="sys"[^>]*>([\s\S]*?)<\/g>/.exec(c4.svg)?.[1] ?? '';
    expect(sys).toMatch(/<rect[^>]*data-body/);
    expect(sys).not.toContain('class="oak-body"');
  });

  it('reserves room below boundary zone children for the bottom-left title and type line', async () => {
    const out = await renderArch(
      spec({
        type: 'architecture',
        nodes: [],
        zones: [
          {
            id: 'z',
            title: 'Ventas',
            kind: 'system-boundary',
            nodes: [{ id: 'api', kind: 'container', title: 'API' }],
            zones: [],
          },
        ],
        edges: [],
      }),
    );
    expect(out.svg).toContain('[Sistema de software]');
    const zone = boxesOf(out.svg, 'oak-zone').get('z');
    const child = boxesOf(out.svg, 'oak-node').get('api');
    expect(zone).toBeDefined();
    expect(child).toBeDefined();
    if (zone && child) expect(zone.y + zone.height - (child.y + child.height)).toBeGreaterThanOrEqual(44);
  });

  it('draws library icons at tile size without the tinted tile', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'oak-arch-icons-'));
    writeIconLibFixture(dir);
    useIconLibsDir(dir);
    try {
      const out = await renderArch(
        spec({
          type: 'architecture',
          nodes: [
            { id: 'lib', title: 'Lambda', icon: 'aws4:lambda' },
            { id: 'brand', title: 'Base', icon: 'db' },
          ],
          edges: [],
        }),
      );
      const group = (id: string): string => new RegExp(`<g class="oak-node" data-id="${id}"[^>]*>([\\s\\S]*?)<\\/g>`).exec(out.svg)?.[1] ?? '';
      const lib = group('lib');
      expect(lib).toContain('<use href="#ix-aws4--lambda" x="20" y="20" width="28" height="28" class="ic"/>');
      expect(lib).not.toContain('ic-tile');
      expect(group('brand')).toContain('class="ic-tile"');
      expect(out.svg).toContain('<symbol id="ix-aws4--lambda" viewBox="0 0 24 24">');
    } finally {
      useIconLibsDir();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('omits the legend when disabled', async () => {
    expect((await renderArch(spec({ ...base, legend: false }))).legend).toBe('');
  });

  it('rejects unknown edge endpoints and duplicated ids with Spanish messages', async () => {
    await expect(renderArch(spec({ ...base, edges: [{ from: 'a', to: 'nope' }] }))).rejects.toThrow('Conexión a → nope: no existe el nodo "nope".');
    await expect(renderArch(spec({ ...base, edges: [{ from: 'z', to: 'a' }] }))).rejects.toThrow('no existe el nodo "z"');
    await expect(renderArch(spec({ ...base, zones: [{ id: 'a', title: 'Dup' }] }))).rejects.toThrow('Id repetido: "a".');
  });
});
