import { memo, type ReactNode } from 'react';
import { SHAPE_PART_PAINT, catalogEdgeLook, edgeDashArray, elementLook, type CatalogEntry, type ElementLook, type ShapePartPaint } from '../../../../src/model/index.ts';
import type { Box } from 'oak-format/engine/render/geometry.js';
import { recipeOf, type ShapePart } from 'oak-format/engine/render/shape-geometry.js';
import { MarkerGlyph } from './EdgeThumb';
import { entryParts } from './thumb-parts';

const WIDTH = 40;
const HEIGHT = 28;
const PAD = 2;
/** Containers and boundaries take their size from what they hold. */
const EMPTY_SIZE = { w: 160, h: 104 } as const;

interface ThumbDrawing {
  parts: readonly ShapePart[];
  transform: string | undefined;
}

const DRAWINGS = new Map<string, ThumbDrawing>();

export function clearCatalogThumbCache(): void {
  DRAWINGS.clear();
}

/** The size it gets on the canvas: many shapes have details of fixed size (a head, a window bar) that only fit there. */
function realBox(entry: CatalogEntry): Box {
  const { w, h } = entry.size.w > 0 && entry.size.h > 0 ? entry.size : EMPTY_SIZE;
  if (entry.geometry === 'bar') return { x: 0, y: 0, width: Math.min(w, h), height: Math.max(w, h) };
  const { minSize } = recipeOf(entry.geometry);
  const k = entry.aspect === 'fixed' ? 1 : Math.max(1, minSize.w / w, minSize.h / h);
  return { x: 0, y: 0, width: w * k, height: h * k };
}

function drawingOf(entry: CatalogEntry): ThumbDrawing {
  const cached = DRAWINGS.get(entry.id);
  if (cached) return cached;
  let drawing: ThumbDrawing;
  if (entry.geometry === 'line') {
    const box = { x: PAD, y: HEIGHT / 2, width: WIDTH - PAD * 2, height: 0 };
    drawing = { parts: entryParts(entry, box), transform: undefined };
  } else {
    const box = realBox(entry);
    const scale = Math.min((WIDTH - PAD * 2) / box.width, (HEIGHT - PAD * 2) / box.height);
    const x = (WIDTH - box.width * scale) / 2;
    const y = (HEIGHT - box.height * scale) / 2;
    drawing = {
      parts: entryParts(entry, box),
      transform: `translate(${x} ${y}) scale(${scale})`,
    };
  }
  DRAWINGS.set(entry.id, drawing);
  return drawing;
}

function paintOf(role: ShapePart['role'], look: ElementLook | undefined): ShapePartPaint {
  const paint = SHAPE_PART_PAINT[role];
  if (look && role === 'body') return { ...paint, fill: look.fill };
  if (look && role === 'light') return { ...paint, fill: '#ffffff' };
  return paint;
}

function partNode(part: ShapePart, key: number, look: ElementLook | undefined, fallbackDash?: 'dashed' | 'dotted'): ReactNode {
  if (part.tag === 'glyph') {
    return (
      <text
        key={key}
        x={part.x}
        y={part.y}
        fontSize={part.size}
        fontWeight={part.bold ? 700 : 400}
        textAnchor="middle"
        dominantBaseline="central"
        fill="currentColor"
      >
        {part.text}
      </text>
    );
  }
  const paint = paintOf(part.role, look);
  const dash = part.dash ?? look?.dash ?? fallbackDash;
  const props = { vectorEffect: 'non-scaling-stroke' as const, ...(dash ? { strokeDasharray: edgeDashArray(dash) } : {}) };
  if (part.tag === 'path') return <path key={key} d={part.d} {...paint} {...props} />;
  if (part.tag === 'rect') return <rect key={key} x={part.x} y={part.y} width={part.w} height={part.h} rx={part.rx} {...paint} {...props} />;
  return <ellipse key={key} cx={part.cx} cy={part.cy} rx={part.rx} ry={part.ry} {...paint} {...props} />;
}

/** Line drawing of a catalog shape fitted with its aspect inside the thumb box. */
export const CatalogThumb = memo(function CatalogThumb({ entry, className = 'h-7 w-10' }: { entry: CatalogEntry; className?: string }) {
  const drawing = drawingOf(entry);
  const edge = catalogEdgeLook(entry);
  const look = elementLook(entry);
  const isLine = entry.geometry === 'line';
  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      aria-hidden
      strokeLinejoin="round"
      strokeLinecap="round"
      className={`${className} flex-none overflow-visible`}
    >
      <g transform={drawing.transform} {...(look ? { color: look.line } : {})}>
        {drawing.parts.map((part, i) => partNode(part, i, look, edge.dash))}
      </g>
      {isLine && <MarkerGlyph marker={edge.start} x={PAD + 1} y={HEIGHT / 2} direction={-1} />}
      {isLine && <MarkerGlyph marker={edge.end} x={WIDTH - PAD - 1} y={HEIGHT / 2} direction={1} />}
    </svg>
  );
});
