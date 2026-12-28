// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import type { DiagramSpecInput } from 'oak-format/engine/types.js';
import { SVGNS } from './dom';
import { traceOutline } from './trace';

const { outlineSpy } = vi.hoisted(() => ({ outlineSpy: vi.fn() }));

vi.mock('./dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./dom')>();
  return {
    ...actual,
    outline: (...args: Parameters<typeof actual.outline>) => {
      outlineSpy();
      return actual.outline(...args);
    },
  };
});

// The web bundle forbids Node imports, so the real core renderers run with the icon registry and ELK layout stubbed.
vi.mock('oak-format/engine/icons.js', () => ({
  isIconName: () => true,
  iconSymbols: () => '',
  resolveIcon: () => undefined,
}));

vi.mock('oak-format/engine/render/graph.js', () => {
  interface BoxLike {
    x: number;
    y: number;
    width: number;
    height: number;
  }
  type ItemLike =
    | { kind: 'leaf'; id: string; width: number; height: number }
    | { kind: 'group'; id: string; children: ItemLike[] };
  const bounds = (boxes: Iterable<BoxLike>, margin = 10): BoxLike => {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const b of boxes) {
      x0 = Math.min(x0, b.x);
      y0 = Math.min(y0, b.y);
      x1 = Math.max(x1, b.x + b.width);
      y1 = Math.max(y1, b.y + b.height);
    }
    if (!Number.isFinite(x0)) return { x: 0, y: 0, width: margin * 2, height: margin * 2 };
    return { x: x0 - margin, y: y0 - margin, width: x1 - x0 + margin * 2, height: y1 - y0 + margin * 2 };
  };
  const eachLeaf = (items: ItemLike[], fn: (item: Extract<ItemLike, { kind: 'leaf' }>) => void): void => {
    for (const item of items) {
      if (item.kind === 'leaf') fn(item);
      else eachLeaf(item.children, fn);
    }
  };
  const layoutGraph = async (items: ItemLike[]): Promise<BoxLike & { boxes: Map<string, BoxLike>; edges: Map<string, never> }> => {
    const boxes = new Map<string, BoxLike>();
    let cursor = 0;
    eachLeaf(items, (leaf) => {
      const width = Math.round(leaf.width);
      boxes.set(leaf.id, { x: cursor, y: 0, width, height: Math.round(leaf.height) });
      cursor += width + 30;
    });
    return { ...bounds(boxes.values()), boxes, edges: new Map<string, never>() };
  };
  const routeContext = (items: ItemLike[], boxes: Map<string, BoxLike>, edges: unknown[], _extra: unknown[] = [], centered: Set<string> = new Set()) => {
    const leaves: Record<string, BoxLike> = {};
    eachLeaf(items, (leaf) => {
      const b = boxes.get(leaf.id);
      if (b) leaves[leaf.id] = b;
    });
    return { edges, leaves, obstacles: [], centered: [...centered] };
  };
  const unplaced = (items: ItemLike[]) => {
    const boxes = new Map<string, BoxLike>();
    eachLeaf(items, (leaf) => boxes.set(leaf.id, { x: 0, y: 0, width: Math.round(leaf.width), height: Math.round(leaf.height) }));
    return { x: 0, y: 0, width: 0, height: 0, boxes, edges: new Map() };
  };
  return {
    bounds,
    layoutGraph,
    routeContext,
    unplaced,
    allPinned: () => false,
    pinned: (_items: ItemLike[], elk: BoxLike & { boxes: Map<string, BoxLike> }) => elk,
    warningsOf: () => ({}),
    holdShadows: (layout: BoxLike) => layout,
    linesRoom: () => [],
  };
});

const GEOMETRY = ['x', 'y', 'width', 'height', 'rx', 'ry', 'd', 'points', 'cx', 'cy', 'r'] as const;

const SPECS = {
  flow: {
    type: 'flow',
    nodes: [
      { id: 'start', kind: 'start' },
      { id: 'end', kind: 'end' },
      { id: 'decision', kind: 'decision', label: '¿Sí?' },
      { id: 'fork', kind: 'fork' },
      { id: 'action', label: 'Acción' },
      { id: 'terminator', kind: 'terminator', label: 'Inicio' },
      { id: 'data', kind: 'data', label: 'Datos' },
      { id: 'document', kind: 'document', label: 'Documento' },
      { id: 'multi-document', kind: 'multi-document', label: 'Documentos' },
      { id: 'predefined', kind: 'predefined', label: 'Subproceso' },
      { id: 'database', kind: 'database', label: 'Base' },
      { id: 'manual-input', kind: 'manual-input', label: 'Entrada' },
      { id: 'manual-operation', kind: 'manual-operation', label: 'Operación' },
      { id: 'preparation', kind: 'preparation', label: 'Preparación' },
      { id: 'connector', kind: 'connector', label: 'A' },
      { id: 'off-page', kind: 'off-page', label: '1' },
      { id: 'delay', kind: 'delay', label: 'Retraso' },
      { id: 'display', kind: 'display', label: 'Pantalla' },
      { id: 'annotation', kind: 'annotation', label: 'Comentario' },
    ],
    edges: [],
  },
  class: {
    type: 'class',
    classes: [
      { id: 'actor', kind: 'actor', label: 'Actor' },
      { id: 'package', kind: 'package', label: 'Paquete' },
      { id: 'node', kind: 'node', label: 'Nodo' },
      { id: 'usecase', kind: 'usecase', label: 'Caso de uso' },
    ],
    relations: [],
  },
  architecture: {
    type: 'architecture',
    nodes: [
      { id: 'person', kind: 'person', title: 'Persona' },
      { id: 'database', kind: 'database', title: 'Base de datos' },
      { id: 'box3d', title: 'Caja 3D', box3d: true },
    ],
    zones: [],
    edges: [],
  },
  state: {
    type: 'state',
    states: [
      { id: 'choice', kind: 'choice', label: '¿Listo?' },
      { id: 'start', kind: 'start' },
      { id: 'end', kind: 'end' },
    ],
    transitions: [],
  },
  er: {
    type: 'er',
    entities: [{ id: 'entity', label: 'Entidad', columns: [{ name: 'id', type: 'uuid', key: 'pk' }] }],
    relations: [],
  },
  mindmap: {
    type: 'mindmap',
    root: { label: 'Mapa', children: [{ label: 'Hijo' }] },
  },
} satisfies Record<string, DiagramSpecInput>;

type FixtureKey = keyof typeof SPECS;

interface Case {
  name: string;
  fixture: FixtureKey;
  selector: string;
  nonRect: boolean;
}

const nodeCase = (fixture: FixtureKey, id: string, nonRect: boolean, name = id): Case => ({
  name,
  fixture,
  selector: `g.oak-node[data-id="${id}"]`,
  nonRect,
});

const CASES: readonly Case[] = [
  nodeCase('flow', 'decision', true),
  nodeCase('flow', 'start', true),
  nodeCase('flow', 'end', true),
  nodeCase('flow', 'fork', false),
  nodeCase('flow', 'action', false),
  nodeCase('flow', 'terminator', true),
  nodeCase('flow', 'data', true),
  nodeCase('flow', 'document', true),
  nodeCase('flow', 'multi-document', true),
  nodeCase('flow', 'predefined', false),
  nodeCase('flow', 'database', true),
  nodeCase('flow', 'manual-input', true),
  nodeCase('flow', 'manual-operation', true),
  nodeCase('flow', 'preparation', true),
  nodeCase('flow', 'connector', true),
  nodeCase('flow', 'off-page', true),
  nodeCase('flow', 'delay', true),
  nodeCase('flow', 'display', true),
  nodeCase('flow', 'annotation', false),
  nodeCase('class', 'actor', true),
  nodeCase('class', 'package', true),
  nodeCase('class', 'node', true),
  nodeCase('class', 'usecase', true),
  nodeCase('architecture', 'person', true),
  nodeCase('architecture', 'database', true),
  nodeCase('architecture', 'box3d', true),
  nodeCase('state', 'choice', true),
  nodeCase('state', 'start', true),
  nodeCase('state', 'end', true),
  nodeCase('er', 'entity', false),
  { name: 'mindmap node', fixture: 'mindmap', selector: 'g.oak-node[data-path="root"]', nonRect: false },
];

const rendered = new Map<FixtureKey, string>();

beforeAll(async () => {
  for (const key of Object.keys(SPECS) as FixtureKey[]) {
    const out = await renderDiagram(parseDiagram(SPECS[key]));
    rendered.set(key, out.svg);
  }
});

afterEach(() => {
  document.body.innerHTML = '';
});

function mount(fixture: FixtureKey): SVGSVGElement {
  const svg = rendered.get(fixture);
  if (!svg) throw new Error(`sin svg para ${fixture}`);
  document.body.innerHTML = svg;
  const root = document.querySelector('svg');
  if (!root) throw new Error('sin svg');
  return root as unknown as SVGSVGElement;
}

describe.each(CASES)('traceOutline over real core SVG: $name', ({ fixture, selector, nonRect }) => {
  it('clones the marked body geometry with the overlay class and never the rounded-box fallback', () => {
    const svg = mount(fixture);
    const group = svg.querySelector(selector);
    expect(group).not.toBeNull();
    if (!group) return;
    const markers = [...group.querySelectorAll('[data-body]')].filter((el) => !el.closest('defs,marker,clipPath,mask,pattern,symbol,.oak-ov'));
    expect(markers).toHaveLength(1);
    const body = markers[0];
    if (!body) return;
    const parent = document.createElementNS(SVGNS, 'g');
    svg.appendChild(parent);
    outlineSpy.mockClear();
    const clone = traceOutline(parent, svg, group, 'sel');
    expect(outlineSpy).not.toHaveBeenCalled();
    expect(clone.localName).toBe(body.localName);
    expect(clone.getAttribute('class')).toBe('sel');
    expect(clone.classList.contains('oak-body')).toBe(false);
    for (const key of GEOMETRY) expect(clone.getAttribute(key), key).toBe(body.getAttribute(key));
    if (nonRect) expect(clone.localName).not.toBe('rect');
  });
});
