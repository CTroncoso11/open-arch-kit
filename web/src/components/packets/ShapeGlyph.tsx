import type { PacketShape } from 'oak-format/engine/model/kinds.js';

const PATHS: Readonly<Record<PacketShape, string>> = {
  circle: 'M10 3a7 7 0 1 0 0 14a7 7 0 1 0 0-14Z',
  square: 'M3.5 3.5h13v13h-13Z',
  diamond: 'M10 2L18 10L10 18L2 10Z',
  hexagon: 'M6 3h8l4 7l-4 7h-8l-4-7Z',
  pill: 'M6 5.5h8a4.5 4.5 0 0 1 0 9h-8a4.5 4.5 0 0 1 0-9Z',
  none: 'M4 16L16 4',
};

/** The shape of a packet, in the current text colour. */
export function ShapeGlyph({ shape }: { shape: PacketShape }) {
  const isNone = shape === 'none';
  return (
    <svg viewBox="0 0 20 20" aria-hidden className="size-5 flex-none" fill={isNone ? 'none' : 'currentColor'} stroke="currentColor" strokeWidth={isNone ? 1.6 : 0} strokeLinecap="round">
      <path d={PATHS[shape]} />
    </svg>
  );
}
