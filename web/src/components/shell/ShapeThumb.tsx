import type { ReactNode } from 'react';
import type { FileKind } from '../../api/schemas';
import type { FlowShape, PaletteZoneKind } from 'oak-format/engine/model/model.js';
import type { PartThumb } from '../../spec/parts/types';

export type ThumbKind = 'box' | FlowShape | `zone-${PaletteZoneKind}` | 'entity' | 'class' | 'interface' | 'state' | 'composite' | PartThumb;

const ZONE: Record<`zone-${PaletteZoneKind}`, { fill: string; line: string }> = {
  'zone-gcp': { fill: '#fdf3ea', line: '#A3978A' },
  'zone-country': { fill: '#F6F4EF', line: '#BFB59E' },
  'zone-store': { fill: '#F1F8EC', line: '#A6D18F' },
  'zone-plain': { fill: '#faf6f1', line: '#CFC6BC' },
};

const isZone = (k: ThumbKind): k is `zone-${PaletteZoneKind}` => Object.hasOwn(ZONE, k);

const NODE = { fill: '#FFFFFF', stroke: 'var(--thumb-line, #7a3b1c)', strokeWidth: 1.4 } as const;
const INK = { stroke: 'var(--thumb-line, #7a3b1c)', strokeWidth: 1.3, fill: 'none' } as const;
const HEAD = '#FBEADC';
const DARK = 'var(--thumb-ink, #1e1a16)';
const LIFE = { stroke: '#A3978A', strokeWidth: 1.2, strokeDasharray: '2 1.5' } as const;

/** Thumbnails of sequence, mind map, gantt, git, chart and wireframe palette entries. */
function partShape(kind: PartThumb): ReactNode {
  switch (kind) {
    case 'sankey-node':
      return (
        <>
          <path d="M9 6.5c6 0 6 5 14 5" fill="none" stroke="#ed5119" strokeWidth="5" opacity=".45" />
          <path d="M7 3v13" stroke="var(--thumb-line, #7a3b1c)" strokeWidth="3" />
        </>
      );
    case 'topic-event':
      return (
        <>
          <path d="M2.5 11h23" {...INK} />
          <rect x="7" y="5" width="14" height="12" rx="2" {...NODE} />
          <path d="M10.5 9.5h7M10.5 12.5h4" {...INK} />
        </>
      );
    case 'topic-group':
      return (
        <>
          <path d="M2.5 6h23M14 9v8" {...INK} />
          <circle cx="14" cy="6" r="3" fill="#ed5119" />
          <rect x="7" y="14" width="14" height="6" rx="1.5" {...NODE} />
        </>
      );
    case 'seq-participant':
      return (
        <>
          <rect x="6" y="2" width="16" height="7" rx="1.5" {...NODE} />
          <path d="M14 9v11" {...LIFE} />
        </>
      );
    case 'seq-actor':
      return (
        <>
          <circle cx="14" cy="5" r="2.8" {...INK} />
          <path d="M14 7.8v6M9 10h10M14 13.8l-4 5M14 13.8l4 5" {...INK} />
        </>
      );
    case 'seq-service':
      return (
        <>
          <rect x="5" y="2.5" width="18" height="9" rx="4.5" {...NODE} />
          <path d="M14 11.5v8.5" {...LIFE} />
        </>
      );
    case 'seq-database':
      return (
        <>
          <path d="M7 5v9c0 1.6 3.1 2.8 7 2.8s7-1.2 7-2.8V5" {...NODE} />
          <ellipse cx="14" cy="5" rx="7" ry="2.6" {...NODE} />
        </>
      );
    case 'seq-queue':
      return (
        <>
          <rect x="3" y="7" width="22" height="8" rx="4" {...NODE} />
          <path d="M8 7v8M12 7v8M16 7v8" {...INK} />
        </>
      );
    case 'seq-external':
      return (
        <>
          <rect x="5" y="2.5" width="18" height="8" rx="1.5" {...NODE} strokeDasharray="2.5 1.5" />
          <path d="M14 10.5v9.5" {...LIFE} />
        </>
      );
    case 'seq-message':
      return (
        <>
          <path d="M4 3v17M24 3v17" {...LIFE} />
          <path d="M4 11h19M20 8.5l3 2.5-3 2.5" {...INK} />
        </>
      );
    case 'seq-note':
      return shape('note');
    case 'seq-block':
      return (
        <>
          <rect x="2.5" y="3" width="23" height="16" rx="1" {...INK} />
          <path d="M2.5 8H10l2-2.5V3" fill={HEAD} stroke="var(--thumb-line, #7a3b1c)" strokeWidth="1.2" />
        </>
      );
    case 'seq-divider':
      return (
        <>
          <path d="M2 11h24" stroke="#A3978A" strokeWidth="1.3" />
          <rect x="8" y="7.5" width="12" height="7" rx="1.5" fill={HEAD} stroke="var(--thumb-line, #7a3b1c)" strokeWidth="1.1" />
        </>
      );
    case 'mind-node':
      return (
        <>
          <path d="M9 11C14 11 14 5 19 5M9 11C14 11 14 17 19 17" {...INK} />
          <rect x="2" y="8" width="9" height="6" rx="3" fill={DARK} />
          <rect x="17" y="2.5" width="9" height="5" rx="2" {...NODE} />
          <rect x="17" y="14.5" width="9" height="5" rx="2" {...NODE} />
        </>
      );
    case 'gantt-task':
      return (
        <>
          <path d="M3 3v16" stroke="#CFC6BC" strokeWidth="1" />
          <rect x="6" y="8" width="17" height="6" rx="2" fill="var(--thumb-line, #7a3b1c)" />
        </>
      );
    case 'gantt-milestone':
      return <path d="M14 4.5L20.5 11L14 17.5L7.5 11Z" fill={DARK} />;
    case 'gantt-section':
      return (
        <>
          <rect x="2" y="3" width="24" height="16" rx="1.5" fill="#faf6f1" stroke="#CFC6BC" strokeWidth="1.1" />
          <rect x="5" y="7" width="10" height="3.5" rx="1.2" fill="var(--thumb-line, #7a3b1c)" />
          <rect x="11" y="12.5" width="12" height="3.5" rx="1.2" fill="#A3978A" />
        </>
      );
    case 'git-commit':
      return (
        <>
          <path d="M2 11h24" {...INK} />
          <circle cx="14" cy="11" r="4" fill={DARK} />
        </>
      );
    case 'git-branch':
      return (
        <>
          <path d="M2 16h24M8 16c4 0 4-9 8-9h10" {...INK} />
          <circle cx="8" cy="16" r="2.4" fill={DARK} />
          <circle cx="20" cy="7" r="2.4" fill="#ed5119" />
        </>
      );
    case 'git-merge':
      return (
        <>
          <path d="M2 16h24M2 6h8c4 0 4 10 8 10" {...INK} />
          <circle cx="7" cy="6" r="2.4" fill="#ed5119" />
          <circle cx="20" cy="16" r="3" fill="#FFFFFF" stroke={DARK} strokeWidth="1.8" />
        </>
      );
    case 'git-tag':
      return (
        <>
          <path d="M4 6.5h13l5 4.5-5 4.5H4Z" fill={HEAD} stroke="var(--thumb-line, #7a3b1c)" strokeWidth="1.3" strokeLinejoin="round" />
          <circle cx="16.5" cy="11" r="1.4" fill={DARK} />
        </>
      );
    case 'chart-series':
      return <path d="M5 19V11M9 19V6M16 19V13M20 19V8M2 19.5h24" stroke="var(--thumb-line, #7a3b1c)" strokeWidth="3" />;
    case 'chart-category':
      return (
        <>
          <path d="M2 16.5h24" stroke="#A3978A" strokeWidth="1.2" />
          <path d="M11 16V6M17 16V9" stroke="var(--thumb-line, #7a3b1c)" strokeWidth="3.5" />
          <path d="M9 20h10" stroke="var(--thumb-line, #7a3b1c)" strokeWidth="1.4" />
        </>
      );
    case 'wire-container':
      return (
        <>
          <rect x="2.5" y="3" width="23" height="16" rx="2" fill="none" stroke="#A3978A" strokeWidth="1.2" strokeDasharray="2.5 1.5" />
          <rect x="5.5" y="6" width="7.5" height="10" rx="1" fill={HEAD} />
          <rect x="15" y="6" width="7.5" height="10" rx="1" fill={HEAD} />
        </>
      );
    case 'wire-nav':
      return (
        <>
          <rect x="2.5" y="4" width="23" height="6" rx="1" fill={DARK} />
          <path d="M5 7h5M13 7h3M18 7h3" stroke="#FFFFFF" strokeWidth="1.2" />
          <path d="M2.5 14h23M2.5 18h15" stroke="#CFC6BC" strokeWidth="1.2" />
        </>
      );
    case 'wire-text':
      return <path d="M4 5.5h14M4 10h20M4 13.5h18M4 17h12" {...INK} />;
    case 'wire-input':
      return (
        <>
          <rect x="2.5" y="6" width="23" height="10" rx="2" {...NODE} />
          <path d="M6 9v4" stroke="var(--thumb-line, #7a3b1c)" strokeWidth="1.2" />
        </>
      );
    case 'wire-button':
      return (
        <>
          <rect x="3" y="6" width="22" height="10" rx="3" fill="var(--thumb-line, #7a3b1c)" />
          <path d="M9 11h10" stroke="#FFFFFF" strokeWidth="1.4" />
        </>
      );
    case 'wire-media':
      return (
        <>
          <rect x="3" y="3" width="22" height="16" rx="1.5" {...NODE} />
          <path d="M5 17l6-6 4 4 3-3 5 5" fill="none" stroke="#A3978A" strokeWidth="1.3" />
          <circle cx="19" cy="7.5" r="1.8" fill="#A3978A" />
        </>
      );
    case 'wire-data':
      return (
        <>
          <rect x="3" y="3" width="22" height="16" rx="1" {...NODE} />
          <path d="M3 8h22M3 12.5h22M11 3v16" stroke="#A3978A" strokeWidth="1" />
        </>
      );
    case 'wire-screen':
      return (
        <>
          <rect x="3" y="2.5" width="22" height="15" rx="1.5" {...NODE} />
          <path d="M3 6h22M11 20.5h6M14 17.5v3" {...INK} />
        </>
      );
  }
}

function shape(kind: ThumbKind): ReactNode {
  switch (kind) {
    case 'box':
      return (
        <>
          <rect x="2" y="4" width="24" height="14" rx="3" {...NODE} />
          <rect x="5" y="7.5" width="7" height="7" rx="1.5" fill="#FBEADC" />
          <path d="M14.5 9h8M14.5 12.5h5" stroke="#A3978A" strokeWidth="1.4" strokeLinecap="round" />
        </>
      );
    case 'action':
      return <rect x="2" y="5" width="24" height="12" rx="4" {...NODE} />;
    case 'decision':
      return <path d="M14 2.5L25.5 11L14 19.5L2.5 11Z" {...NODE} strokeLinejoin="round" />;
    case 'start':
      return <circle cx="14" cy="11" r="6" fill="var(--thumb-ink, #1e1a16)" />;
    case 'end':
      return (
        <>
          <circle cx="14" cy="11" r="7" fill="#FFFFFF" stroke="var(--thumb-ink, #1e1a16)" strokeWidth="1.4" />
          <circle cx="14" cy="11" r="4" fill="var(--thumb-ink, #1e1a16)" />
        </>
      );
    case 'note':
      return (
        <>
          <path d="M3 3.5H20.5L25 8V18.5H3Z" fill="#FBF6E6" stroke="#B07D00" strokeWidth="1.3" strokeLinejoin="round" />
          <path d="M20.5 3.5V8H25" fill="none" stroke="#B07D00" strokeWidth="1.3" strokeLinejoin="round" />
        </>
      );
    case 'fork':
      return (
        <>
          <rect x="3" y="9" width="22" height="4" rx="1" fill="var(--thumb-ink, #1e1a16)" />
          <path d="M8 13v4M20 13v4M14 5v4" stroke="var(--thumb-line, #7a3b1c)" strokeWidth="1.3" />
        </>
      );
    case 'entity':
      return (
        <>
          <rect x="3" y="2.5" width="22" height="17" rx="2" {...NODE} />
          <path d="M3.7 3.2h20.6V8H3.7Z" fill={HEAD} />
          <path d="M3 8h22M7 11.5h12M7 15h9" {...INK} />
        </>
      );
    case 'class':
    case 'interface':
      return (
        <>
          <rect x="4" y="2.5" width="20" height="17" rx="1.5" {...NODE} strokeDasharray={kind === 'interface' ? '2.5 1.5' : undefined} />
          <path d="M4 8h20M4 13.5h20" {...INK} />
        </>
      );
    case 'state':
      return <rect x="3" y="5" width="22" height="12" rx="6" {...NODE} />;
    case 'composite':
      return (
        <>
          <rect x="2" y="2.5" width="24" height="17" rx="4" {...NODE} />
          <path d="M2 7h24" {...INK} />
          <rect x="7" y="10" width="14" height="6.5" rx="3.2" fill={HEAD} stroke="#A3978A" strokeWidth="1.1" />
        </>
      );
    default: {
      if (!isZone(kind)) return partShape(kind);
      const z = ZONE[kind];
      return (
        <>
          <rect x="2" y="3" width="24" height="16" rx="3" fill={z.fill} stroke={z.line} strokeWidth="1.3" strokeDasharray="3 2" />
          <path d="M2.65 6.5V6a2.35 2.35 0 0 1 2.35-2.35h18A2.35 2.35 0 0 1 25.35 6v.5Z" fill={z.line} opacity=".45" />
        </>
      );
    }
  }
}

/** Miniature of what a palette item draws on the canvas. */
export function ShapeThumb({ kind }: { kind: ThumbKind }) {
  return (
    <svg viewBox="0 0 28 22" aria-hidden className="h-[18px] w-[23px] flex-none">
      {shape(kind)}
    </svg>
  );
}

const KIND_SHAPE: Partial<Record<FileKind, ThumbKind>> = { architecture: 'zone-gcp', er: 'entity', class: 'class' };

function kindShape(kind: FileKind) {
  const reuse = KIND_SHAPE[kind];
  if (reuse) return shape(reuse);
  switch (kind) {
    case 'flow':
      return (
        <>
          <rect x="1.5" y="7" width="10" height="8" rx="2.5" {...NODE} />
          <rect x="16.5" y="7" width="10" height="8" rx="2.5" {...NODE} />
          <path d="M11.5 11h4M13.5 9l2 2-2 2" {...INK} />
        </>
      );
    case 'gantt':
      return <path d="M3 5h12M8 11h14M12 17h12" stroke="var(--thumb-line, #7a3b1c)" strokeWidth="3" strokeLinecap="round" />;
    case 'sequence':
      return (
        <>
          <rect x="3" y="2" width="7" height="4" rx="1" {...NODE} />
          <rect x="18" y="2" width="7" height="4" rx="1" {...NODE} />
          <path d="M6.5 6v14M21.5 6v14" stroke="#A3978A" strokeWidth="1.2" strokeDasharray="2 1.5" />
          <path d="M6.5 11h14M18.5 9l2 2-2 2M21.5 16h-14" {...INK} />
        </>
      );
    case 'state':
      return (
        <>
          <circle cx="5" cy="11" r="2.6" fill="var(--thumb-ink, #1e1a16)" />
          <path d="M7.6 11h4" {...INK} />
          <rect x="12" y="6" width="14" height="10" rx="5" {...NODE} />
        </>
      );
    case 'mindmap':
      return (
        <>
          <path d="M14 11L4 4M14 11L4 18M14 11L24 4M14 11L24 18" {...INK} />
          <ellipse cx="14" cy="11" rx="5.5" ry="3.6" fill="var(--thumb-ink, #1e1a16)" />
        </>
      );
    case 'gitgraph':
      return (
        <>
          <path d="M3 16h22M8 16c3 0 3-8 7-8h4c3 0 4 8 6 8" {...INK} />
          <circle cx="5" cy="16" r="2.2" fill="var(--thumb-ink, #1e1a16)" />
          <circle cx="15" cy="8" r="2.2" fill="#ed5119" />
          <circle cx="23" cy="16" r="2.2" fill="var(--thumb-ink, #1e1a16)" />
        </>
      );
    case 'chart':
      return <path d="M5 19V12M11 19V6M17 19V9M23 19V3M2 19.5h24" stroke="var(--thumb-line, #7a3b1c)" strokeWidth="3" />;
    case 'wireframe':
      return (
        <>
          <rect x="8" y="1.5" width="12" height="19" rx="2" {...NODE} />
          <path d="M10.5 6h7M10.5 9.5h7M10.5 13h4" {...INK} />
        </>
      );
    case 'sankey':
      return (
        <>
          <path d="M5 5.5h3c5 0 6 0 11 0h4M5 9h3c5 0 6 7.5 11 7.5h4" fill="none" stroke="#ed5119" strokeWidth="3" opacity=".55" />
          <path d="M4 3v13M24 3v5M24 14v5" stroke="var(--thumb-line, #7a3b1c)" strokeWidth="2.5" />
        </>
      );
    case 'topic':
      return (
        <>
          <path d="M2.5 6h23M2.5 16h23" {...INK} />
          <rect x="5" y="3" width="5" height="6" rx="1" {...NODE} />
          <rect x="12" y="3" width="5" height="6" rx="1" {...NODE} />
          <rect x="5" y="13" width="5" height="6" rx="1" {...NODE} />
          <circle cx="21.5" cy="6" r="2" fill="#ed5119" />
        </>
      );
    case 'pages':
      return (
        <>
          <rect x="7" y="2" width="19" height="15" rx="1.5" {...NODE} />
          <rect x="2" y="6" width="19" height="15" rx="1.5" {...NODE} />
          <path d="M5.5 11h11M5.5 15h8" {...INK} />
        </>
      );
    default:
      return (
        <>
          <rect x="2" y="3.5" width="24" height="15" rx="1.5" {...NODE} />
          <path d="M5.5 8h10M5.5 11.5h17M5.5 14.5h13" {...INK} />
        </>
      );
  }
}

/** Miniature that stands for a whole diagram type (new-file picker). */
export function KindThumb({ kind }: { kind: FileKind }) {
  return (
    <svg viewBox="0 0 28 22" aria-hidden className="h-[22px] w-[28px] flex-none">
      {kindShape(kind)}
    </svg>
  );
}
