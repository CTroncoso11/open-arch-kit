import type { EdgeLine, EdgeWeight } from 'oak-format/engine/specs/common.js';
import type { FlowNodeKind } from 'oak-format/engine/types.js';
import type { Imported } from '../index.js';
import { cssHex } from 'oak-format/engine/model/css-colors.js';
import { IdPool, Losses, oneLine, pick, toId, type EdgeInput, type FlowInput, type FlowNodeInput } from '../shared.js';
import { ExcalidrawDocumentSchema, ExcalidrawElementSchema, type ExcalidrawElement } from './schema.js';
import { convertTexts } from '../../i18n/convert.js';
import { normalizeAngle } from 'oak-format/engine/geometry-rotation.js';

type ShapeInput = NonNullable<FlowInput['shapes']>[number];
type Outline = 'rect' | 'ellipse' | 'diamond';
type Point = readonly [number, number];

const OUTLINES: Readonly<Record<string, Outline>> = { rectangle: 'rect', ellipse: 'ellipse', diamond: 'diamond' };
const NODE_KIND: Readonly<Record<Outline, FlowNodeKind>> = { rect: 'action', ellipse: 'action', diamond: 'decision' };

const DROPPED: Readonly<Record<string, 'freedraw' | 'image' | 'frame' | 'embed'>> = {
  freedraw: 'freedraw',
  image: 'image',
  frame: 'frame',
  magicframe: 'frame',
  embeddable: 'embed',
  iframe: 'embed',
};

const MARGIN = 20;

const outlineOf = (e: ExcalidrawElement | undefined): Outline | undefined => (e ? pick(OUTLINES, e.type) : undefined);
/** Excalidraw turns clockwise around the centre, in radians. */
const angleOf = (e: ExcalidrawElement): number => normalizeAngle((e.angle * 180) / Math.PI);
const textOf = (e: ExcalidrawElement): string => (e.originalText ?? e.text ?? '').trim();

/** Node id from its label: lower-case words joined by `-`, at most 40 characters. */
function idFrom(label: string): string {
  return toId(label.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-'), '').slice(0, 40).replace(/[-_.]+$/, '');
}

function readElements(text: string, losses: Losses): ExcalidrawElement[] {
  let json: unknown;
  try {
    json = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    throw new Error(convertTexts().excalidraw.invalidJson);
  }
  const doc = ExcalidrawDocumentSchema.safeParse(json);
  if (!doc.success) throw new Error(convertTexts().excalidraw.notScene);
  return doc.data.elements.flatMap((raw) => {
    const r = ExcalidrawElementSchema.safeParse(raw);
    if (!r.success) losses.add(convertTexts().excalidraw.invalid);
    return r.success && !r.data.isDeleted ? [r.data] : [];
  });
}

/** Excalidraw colours as `#rrggbb`; transparent and near-black ink (the default stroke) give undefined. */
class Colors {
  constructor(private readonly losses: Losses) {}

  hex(raw: string | undefined): string | undefined {
    if (!raw || raw === 'transparent') return undefined;
    const hex = cssHex(raw);
    if (hex) return hex;
    this.losses.add(convertTexts().excalidraw.color);
    return undefined;
  }

  ink(raw: string | undefined): string | undefined {
    const hex = this.hex(raw);
    return hex && [1, 3, 5].some((i) => parseInt(hex.slice(i, i + 2), 16) > 0x50) ? hex : undefined;
  }
}

function endpoints(e: ExcalidrawElement, losses: Losses): [Point, Point] {
  const pts = e.points && e.points.length >= 2 ? e.points : [[0, 0] as const, [e.width, e.height] as const];
  if (pts.length > 2) losses.add(convertTexts().excalidraw.bends);
  const first = pts[0] ?? [0, 0];
  const last = pts[pts.length - 1] ?? first;
  return [
    [e.x + first[0], e.y + first[1]],
    [e.x + last[0], e.y + last[1]],
  ];
}

function edgeLine(style: string | undefined): EdgeLine | undefined {
  return style === 'dashed' || style === 'dotted' ? style : undefined;
}

function edgeWeight(width: number | undefined): EdgeWeight | undefined {
  if (width === undefined) return undefined;
  if (width <= 1) return 'thin';
  return width >= 4 ? 'thick' : undefined;
}

class Importer {
  private readonly losses = new Losses();
  private readonly colors = new Colors(this.losses);
  private readonly elements: ExcalidrawElement[];
  private readonly pool = new IdPool();
  private readonly byId: Map<string, ExcalidrawElement>;
  /** Text element inside each shape or arrow, by container id. */
  private readonly labels = new Map<string, ExcalidrawElement>();
  private readonly nodeIds = new Map<string, string>();
  private readonly groups = new Map<string, string>();
  private readonly nodes: FlowNodeInput[] = [];
  private readonly edges: EdgeInput[] = [];
  private readonly shapes: ShapeInput[] = [];
  /** The names of the frames, which nothing in the drawing keeps. */
  private readonly frames: string[] = [];
  private readonly corners: { id: string; x: number; y: number }[] = [];

  constructor(text: string) {
    this.elements = readElements(text, this.losses);
    this.byId = new Map(this.elements.map((e) => [e.id, e]));
    for (const e of this.elements) {
      const container = e.type === 'text' && e.containerId ? this.byId.get(e.containerId) : undefined;
      if (e.containerId && container && (outlineOf(container) || container.type === 'arrow' || container.type === 'line')) this.labels.set(e.containerId, e);
    }
  }

  run(): Imported {
    this.makeNodes();
    for (const e of this.elements) this.place(e);
    if (this.frames.length > 0) this.losses.add(convertTexts().excalidraw.frameNames(this.frames.join(', ')));
    this.losses.add(convertTexts().excalidraw.style);
    const data: FlowInput = { type: 'flow', nodes: this.nodes, edges: this.edges };
    this.normalize(data);
    return { data, losses: this.losses.list() };
  }

  private label(id: string): string {
    const t = this.labels.get(id);
    return t ? oneLine(textOf(t)) : '';
  }

  private makeNodes(): void {
    const bound = new Set<string>();
    for (const e of this.elements) {
      if (e.type !== 'arrow') continue;
      for (const b of [e.startBinding, e.endBinding]) if (b && outlineOf(this.byId.get(b.elementId))) bound.add(b.elementId);
    }
    let chosen = this.elements.filter((e) => bound.has(e.id));
    if (chosen.length === 0) {
      chosen = this.elements.filter((e) => outlineOf(e) && this.label(e.id));
      if (chosen.length === 0) throw new Error(convertTexts().excalidraw.empty);
      this.losses.add(convertTexts().excalidraw.promoted);
    }
    chosen.forEach((e, i) => {
      const outline = outlineOf(e) ?? 'rect';
      const label = this.label(e.id);
      const id = this.pool.fresh(idFrom(label) || `n${i + 1}`);
      this.nodeIds.set(e.id, id);
      if (outline === 'ellipse') this.losses.add(convertTexts().excalidraw.ellipse);
      const node: FlowNodeInput = { id };
      const angle = angleOf(e);
      const kind = NODE_KIND[outline];
      if (kind !== 'action') node.kind = kind;
      if (label) node.label = label;
      const fill = this.colors.hex(e.backgroundColor);
      const stroke = this.colors.ink(e.strokeColor);
      if (fill) node.fill = fill;
      if (stroke) node.stroke = stroke;
      if (angle !== 0) node.rotate = angle;
      this.nodes.push(node);
      this.corners.push({ id, x: e.x, y: e.y });
    });
  }

  private place(e: ExcalidrawElement): void {
    const dropped = pick(DROPPED, e.type);
    if (dropped) {
      if (dropped === 'frame' && e.name?.trim()) this.frames.push(`"${oneLine(e.name)}"`);
      return this.losses.add(convertTexts().excalidraw[dropped]);
    }
    if (e.link) this.losses.add(convertTexts().excalidraw.links);
    if (this.nodeIds.has(e.id)) {
      if (e.groupIds.length > 0) this.losses.add(convertTexts().excalidraw.groups);
      return;
    }
    const outline = outlineOf(e);
    if (outline) return this.addShape(e, { kind: outline, x: e.x, y: e.y, text: this.label(e.id) });
    switch (e.type) {
      case 'arrow':
        return this.addArrow(e);
      case 'line':
        this.losses.add(convertTexts().excalidraw.line);
        return this.addFreeArrow(e);
      case 'text': {
        if (e.containerId && this.labels.get(e.containerId) === e) return;
        const text = textOf(e);
        if (text) this.addShape(e, { kind: 'text', x: e.x, y: e.y, text });
        return;
      }
      default:
        this.losses.add(convertTexts().excalidraw.unknownElement(e.type));
    }
  }

  private addArrow(e: ExcalidrawElement): void {
    const from = e.startBinding ? this.nodeIds.get(e.startBinding.elementId) : undefined;
    const to = e.endBinding ? this.nodeIds.get(e.endBinding.elementId) : undefined;
    if (from === undefined || to === undefined) {
      if (e.startBinding || e.endBinding) this.losses.add(convertTexts().excalidraw.dangling);
      return this.addFreeArrow(e);
    }
    if ((e.points?.length ?? 0) > 2) this.losses.add(convertTexts().excalidraw.edgeBends);
    const start = Boolean(e.startArrowhead);
    const end = Boolean(e.endArrowhead);
    const reversed = start && !end;
    const edge: EdgeInput = { from: reversed ? to : from, to: reversed ? from : to };
    const label = this.label(e.id);
    if (label) edge.label = label;
    if (start && end) edge.kind = 'both';
    else if (!start && !end) edge.kind = 'plain';
    const line = edgeLine(e.strokeStyle);
    const weight = edgeWeight(e.strokeWidth);
    const color = this.colors.ink(e.strokeColor);
    if (line) edge.line = line;
    if (weight) edge.weight = weight;
    if (color) edge.color = color;
    this.edges.push(edge);
  }

  private addFreeArrow(e: ExcalidrawElement): void {
    const [[x, y], [x2, y2]] = endpoints(e, this.losses);
    this.addShape(e, { kind: 'arrow', x, y, x2, y2, text: this.label(e.id) });
  }

  private addShape(e: ExcalidrawElement, base: Omit<ShapeInput, 'id'>): void {
    const angle = angleOf(e);
    const shape: ShapeInput = { id: this.pool.fresh(`s${this.shapes.length + 1}`), ...base };
    if (!shape.text) delete shape.text;
    if (angle !== 0) {
      if (base.kind === 'arrow') this.losses.add(convertTexts().excalidraw.rotated);
      else shape.rotate = angle;
    }
    if (base.kind !== 'text' && base.kind !== 'arrow') {
      if (e.width > 0) shape.width = e.width;
      if (e.height > 0) shape.height = e.height;
    }
    const stroke = this.colors.ink(e.strokeColor);
    const fill = base.kind === 'text' || base.kind === 'arrow' ? undefined : this.colors.hex(e.backgroundColor);
    const color = stroke ?? fill;
    if (color) shape.color = color;
    if (fill) shape.fill = true;
    const group = e.groupIds[0];
    if (e.groupIds.length > 1) this.losses.add(convertTexts().excalidraw.innerGroups);
    if (group !== undefined) {
      const name = this.groups.get(group) ?? `g${this.groups.size + 1}`;
      this.groups.set(group, name);
      shape.group = name;
    }
    this.shapes.push(shape);
  }

  /** Moves everything so the top-left-most element sits at (MARGIN, MARGIN), in whole pixels. */
  private normalize(data: FlowInput): void {
    // A loop: `Math.min(...all)` takes every number as an argument, and a large drawing has more than a call can have.
    let left = Infinity;
    let top = Infinity;
    for (const c of this.corners) {
      left = Math.min(left, c.x);
      top = Math.min(top, c.y);
    }
    for (const s of this.shapes) {
      left = Math.min(left, s.x, s.x2 ?? s.x);
      top = Math.min(top, s.y, s.y2 ?? s.y);
    }
    const dx = MARGIN - left;
    const dy = MARGIN - top;
    const at = (v: number, d: number): number => Math.round(v + d);
    data.positions = Object.fromEntries(this.corners.map((c) => [c.id, { x: at(c.x, dx), y: at(c.y, dy) }]));
    if (this.shapes.length === 0) return;
    data.shapes = this.shapes.map((s) => {
      const out: ShapeInput = { ...s, x: at(s.x, dx), y: at(s.y, dy) };
      if (s.x2 !== undefined) out.x2 = at(s.x2, dx);
      if (s.y2 !== undefined) out.y2 = at(s.y2, dy);
      if (s.width !== undefined) out.width = Math.max(1, Math.round(s.width));
      if (s.height !== undefined) out.height = Math.max(1, Math.round(s.height));
      return out;
    });
  }
}

/** Excalidraw scene (`.excalidraw` file or clipboard JSON) → flow spec input: shapes joined by arrows become nodes and edges, the rest free shapes. */
export function importExcalidraw(text: string): Imported {
  return new Importer(text).run();
}
