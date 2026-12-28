import type { Ref } from 'react';
import type { TextMetrics } from './caret';

const LOOK = {
  caret: 'bg-ember/9',
  mark: 'bg-brand/13 shadow-[inset_2px_0_0_var(--color-brand)]',
  run: 'bg-ember/26',
} as const;

interface LineBandsProps {
  metrics: TextMetrics;
  /** The line of the caret, and the one of what is selected in the canvas. 0 for none. */
  caret: number;
  mark: number;
  running: ReadonlySet<number>;
  /** The layer that goes up and down with the text. */
  layerRef: Ref<HTMLDivElement>;
}

/** The lines that stand out, behind the letters: the text is not written again when they change. */
export function LineBands({ metrics: { y, line: height }, caret, mark, running, layerRef }: LineBandsProps) {
  const bands: { look: keyof typeof LOOK; line: number; key: string }[] = [
    { look: 'caret', line: caret, key: 'caret' },
    { look: 'mark', line: mark, key: 'mark' },
    ...[...running].map((line) => ({ look: 'run' as const, line, key: `run-${line}` })),
  ];
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <div ref={layerRef} className="absolute inset-x-0 top-0 will-change-transform">
        {bands.map(({ look, line, key }) => line > 0 && <span key={key} data-band={look} className={`absolute inset-x-0 rounded-md ${LOOK[look]}`} style={{ top: y + (line - 1) * height, height }} />)}
      </div>
    </div>
  );
}
