import type { ReactNode } from 'react';
import { SHADOWS, type ArrowMotion, type ArrowSpeed, type Shadow, type Travel } from 'oak-format/engine/model/kinds.js';

export type PreviewKind = 'route' | 'line' | 'weight' | 'shadow';

const ROUTE_PATH: Readonly<Record<string, string>> = {
  ortho: 'M2 10H14V2H26',
  curved: 'M2 10C15 10 13 2 26 2',
  straight: 'M2 10L26 2',
};
const DASH: Readonly<Record<string, string>> = { dashed: '4 3', dotted: '0.1 3' };
const WIDTH: Readonly<Record<string, number>> = { thin: 1, normal: 1.6, thick: 3 };

function Mini({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 28 12" className="h-3 w-7 flex-none" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  );
}

/** Tiny drawing of one option of a line or a box, in the current text colour. */
export function StylePreview({ kind, value }: { kind: PreviewKind; value: string }) {
  if (kind === 'shadow') return <ShadowPreview value={SHADOWS.find((shadow) => shadow === value) ?? 'none'} />;
  return (
    <Mini>
      <path
        d={kind === 'route' ? (ROUTE_PATH[value] ?? ROUTE_PATH.ortho) : 'M2 6H26'}
        strokeWidth={kind === 'weight' ? (WIDTH[value] ?? 1.6) : 1.6}
        strokeDasharray={kind === 'line' ? DASH[value] : undefined}
      />
    </Mini>
  );
}

const SHADOW_FILTER: Readonly<Record<Shadow, string | undefined>> = {
  none: undefined,
  soft: 'drop-shadow(0 1px 1px color-mix(in srgb, var(--color-navy) 45%, transparent))',
  deep: 'drop-shadow(0 3px 2.5px color-mix(in srgb, var(--color-navy) 75%, transparent))',
  hard: 'drop-shadow(2.5px 2.5px 0 var(--color-navy))',
};

/** A small box that casts the shadow it stands for. */
export function ShadowPreview({ value }: { value: Shadow }) {
  return (
    <svg viewBox="0 0 28 20" className="h-5 w-7 flex-none overflow-visible" aria-hidden="true">
      <rect x="5" y="3" width="18" height="11" rx="2" fill="var(--color-white)" stroke="currentColor" strokeWidth="1.2" style={{ filter: SHADOW_FILTER[value] }} />
    </svg>
  );
}

export function MotionPreview({ value }: { value: ArrowMotion }) {
  return (
    <Mini>
      {value === 'glow' && <path d="M4 6H24" strokeWidth="7" opacity=".3" />}
      <path d="M2 6H26" strokeDasharray={value === 'dashes' ? DASH.dashed : undefined} />
      {value === 'dot' && <circle cx="14" cy="6" r="3.4" fill="currentColor" stroke="none" />}
    </Mini>
  );
}

const TIPS: Readonly<Record<Travel, string>> = { forward: 'M20 2L25 6L20 10', back: 'M8 2L3 6L8 10', both: 'M20 2L25 6L20 10M8 2L3 6L8 10' };

export function TravelPreview({ value }: { value: Travel }) {
  return (
    <Mini>
      <path d={`M3 6H25${TIPS[value]}`} />
    </Mini>
  );
}

const CHEVRONS: Readonly<Record<ArrowSpeed, readonly number[]>> = { slow: [12], normal: [9, 15], fast: [6, 12, 18] };

export function SpeedPreview({ value }: { value: ArrowSpeed }) {
  return (
    <Mini>
      {CHEVRONS[value].map((x) => (
        <path key={x} d={`M${x} 2L${x + 4} 6L${x} 10`} />
      ))}
    </Mini>
  );
}
