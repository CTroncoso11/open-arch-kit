import { useLayoutEffect, useMemo, type RefObject } from 'react';
import type { TextCursor } from '../../sync/text-cursor-store';
import type { TextMetrics } from './caret';
import { caretMarks } from './remote';

interface Props {
  text: string;
  cursors: readonly TextCursor[];
  metrics: TextMetrics;
  /** The layer the editor moves with its scroll. */
  innerRef: RefObject<HTMLDivElement | null>;
  /** Called once the layer exists, so the editor can scroll it into place. */
  onShown: () => void;
}

/** The cursors and selections of the other people typing in the shared text. */
export function RemoteCarets({ text, cursors, metrics, innerRef, onShown }: Props) {
  const marks = useMemo(() => caretMarks(text, cursors), [text, cursors]);
  useLayoutEffect(onShown, [onShown]);
  const left = (col: number): number => metrics.x + col * metrics.ch;
  const top = (line: number): number => metrics.y + line * metrics.line;

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[2] overflow-hidden">
      <div ref={innerRef} className="absolute top-0 left-0 will-change-transform">
        {marks.map((m) => (
          <div key={m.key}>
            {m.ranges.map((r) => (
              <span
                key={r.line}
                className="absolute opacity-20"
                style={{ left: left(r.from), top: top(r.line), width: Math.max(metrics.ch / 2, (r.to - r.from) * metrics.ch), height: metrics.line, background: m.color }}
              />
            ))}
            <span className="absolute w-0.5" style={{ left: left(m.col) - 1, top: top(m.line), height: metrics.line, background: m.color }} />
            <span
              className="absolute rounded-sm px-1 font-sans text-[10px] leading-[14px] font-bold whitespace-nowrap text-white"
              style={{ left: left(m.col) - 1, top: Math.max(0, top(m.line) - 14), background: m.color }}
            >
              {m.name}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
