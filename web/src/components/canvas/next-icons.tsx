import type { ReactNode } from 'react';
import type { ThumbKind } from '../shell/ShapeThumb';

const DOT = { fill: 'currentColor', stroke: 'none' } as const;

/** Palette thumbnails plus the architecture box looks the "what comes next" menu offers. */
export type NextGlyph = ThumbKind | 'box3d' | 'box-ext' | 'box-prop';

const GLYPH: Partial<Record<NextGlyph, ReactNode>> = {
  action: <rect x="3" y="6" width="14" height="8" rx="2" />,
  decision: <path d="M10 3.5 16.5 10 10 16.5 3.5 10Z" />,
  start: <circle cx="10" cy="10" r="4.5" {...DOT} />,
  end: (
    <>
      <circle cx="10" cy="10" r="5.5" />
      <circle cx="10" cy="10" r="2.6" {...DOT} />
    </>
  ),
  note: <path d="M4.5 3.5h8l3 3v10h-11ZM12.5 3.5v3h3" />,
  fork: <rect x="3" y="8.6" width="14" height="2.8" rx="1" {...DOT} />,
  box: <rect x="3.5" y="5" width="13" height="10" rx="1.5" />,
  box3d: <path d="M3.5 7.5h10v8.5h-10ZM3.5 7.5 6 5h10l-2.5 2.5M16 5v8.5l-2.5 2.5" />,
  'box-ext': (
    <>
      <rect x="3.5" y="5" width="13" height="10" rx="1.5" />
      <path d="M10.5 8h3v3M13.5 8 9 12.5" />
    </>
  ),
  'box-prop': <rect x="3.5" y="5" width="13" height="10" rx="1.5" strokeDasharray="2.4 1.8" />,
  entity: <path d="M4.5 4h11a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 14.5v-9A1.5 1.5 0 0 1 4.5 4ZM3 8h14" />,
  class: <path d="M4.5 3h11A1.5 1.5 0 0 1 17 4.5v11a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 15.5v-11A1.5 1.5 0 0 1 4.5 3ZM3 7.5h14M3 12h14" />,
  interface: <path strokeDasharray="2.2 1.6" d="M4.5 3h11A1.5 1.5 0 0 1 17 4.5v11a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 15.5v-11A1.5 1.5 0 0 1 4.5 3ZM3 7.5h14" />,
  state: <rect x="3" y="5.5" width="14" height="9" rx="4.5" />,
  composite: (
    <>
      <rect x="2.5" y="3.5" width="15" height="13" rx="3" />
      <rect x="6" y="9" width="8" height="4.5" rx="2.2" />
    </>
  ),
};

/** Line drawing of a palette shape in the current text colour, so it reads in light and dark themes. */
export function NextIcon({ kind, className = 'size-5' }: { kind: NextGlyph; className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 20 20" className={`flex-none fill-none stroke-current stroke-[1.5] ${className}`} strokeLinejoin="round" strokeLinecap="round">
      {GLYPH[kind] ?? GLYPH.box}
    </svg>
  );
}
