import type { ReactNode } from 'react';
import type { EdgeMarker } from 'oak-format/engine/model/kinds.js';
import { presetEdgeLook, type EdgePreset } from '../../../../src/model/index.ts';
import { markerSvg } from 'oak-format/engine/render/markers.js';

const W = 36;
const H = 12;
const MARKER_SCALE = 0.5;

export function MarkerGlyph({
  marker,
  x,
  y,
  direction,
  scale = MARKER_SCALE,
}: {
  marker: EdgeMarker | undefined;
  x: number;
  y: number;
  direction: 1 | -1;
  scale?: number;
}): ReactNode {
  const markerSvgData = markerSvg(marker, { x, y, direction, scale });
  if (!markerSvgData) return null;
  const paints = {
    solid: { fill: 'currentColor' },
    hollow: { fill: 'none', stroke: 'currentColor', strokeWidth: 1.2 },
    line: { fill: 'none', stroke: 'currentColor', strokeWidth: 1.2 },
    ring: { fill: '#FFFFFF', stroke: 'currentColor', strokeWidth: 1.2 },
  } as const;
  return markerSvgData.parts.map((part, i) => {
    const paint = paints[part.paint ?? markerSvgData.paint];
    return part.tag === 'path' ? (
      <path key={i} d={part.d} {...paint} strokeLinejoin="round" strokeLinecap="round" />
    ) : (
      <circle key={i} cx={part.cx} cy={part.cy} r={part.r} {...paint} />
    );
  });
}

/** Small line preview with its end markers for an edge preset tile. */
export function EdgeThumb({ preset, className = 'h-5 w-9' }: { preset: EdgePreset; className?: string }) {
  const look = presetEdgeLook(preset);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} aria-hidden strokeLinejoin="round" strokeLinecap="round" className={`${className} flex-none overflow-visible`}>
      <path
        d={`M3 ${H / 2}H${W - 3}`}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        {...(look.dashArray ? { strokeDasharray: look.dashArray } : {})}
      />
      <MarkerGlyph marker={look.start} x={4} y={H / 2} direction={-1} />
      <MarkerGlyph marker={look.end} x={W - 4} y={H / 2} direction={1} />
    </svg>
  );
}
