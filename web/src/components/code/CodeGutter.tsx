import type { Ref } from 'react';
import { codePartsTexts } from '../../../../src/i18n/code-parts.ts';
import type { TextMetrics } from './caret';
import { PlayMark } from './parts/PlayMark';
import type { CodePlay } from './useCodePlay';
import { usePatchedLines } from './usePatchedLines';

interface CodeGutterProps extends Pick<CodePlay, 'targets' | 'playing' | 'toggle'> {
  /** The number of each line, in HTML. */
  lines: readonly string[];
  metrics: TextMetrics;
  /** A line with a problem says it with its number, and does not play. */
  isWrong: (line: number) => boolean;
  /** The layer that goes up and down with the text. */
  layerRef: Ref<HTMLDivElement>;
}

const MIN_WIDTH = 38;
const DIGIT = 8;
const PADDING = 18;

/** The numbers of the lines, and the play button of the ones that move something. */
export function CodeGutter({ lines, metrics: { y, line: height }, targets, playing, toggle, isWrong, layerRef }: CodeGutterProps) {
  const numbers = usePatchedLines<HTMLDivElement>(lines);
  const texts = codePartsTexts();
  return (
    <div className="flex-none overflow-hidden text-right text-muted select-none" style={{ width: Math.max(MIN_WIDTH, String(lines.length).length * DIGIT + PADDING) }}>
      <div ref={layerRef} className="relative will-change-transform" style={{ paddingTop: y }}>
        <div ref={numbers} aria-hidden className="pr-2.5 font-mono text-[13px] opacity-85" style={{ lineHeight: `${height}px` }} />
        {[...targets].map(([line, target]) =>
          line > lines.length || isWrong(line) ? null : (
            <div key={line} className="absolute inset-x-0 bg-white" style={{ top: y + (line - 1) * height, height }}>
              <PlayMark isPlaying={playing === line} label={playing === line ? texts.stop : texts.play(line)} onPress={() => toggle(line, target)} />
            </div>
          ),
        )}
      </div>
    </div>
  );
}
