import { Glyph } from '../../ui/Glyph';
import { KEEPS_FOCUS } from './keep-focus';

/** The play button beside a line that moves. A finger gets more room than what is drawn, which keeps the height of a line. */
export const PlayMark = ({ isPlaying, label, onPress }: { isPlaying: boolean; label: string; onPress: () => void }) => (
  <button
    type="button"
    aria-label={label}
    aria-pressed={isPlaying}
    {...KEEPS_FOCUS}
    onClick={onPress}
    className="relative flex h-[26px] w-full cursor-pointer items-center justify-end rounded-md pr-2 text-action focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand aria-pressed:bg-ember aria-pressed:text-on-ember pointer-coarse:after:absolute pointer-coarse:after:top-1/2 pointer-coarse:after:left-1/2 pointer-coarse:after:size-11 pointer-coarse:after:-translate-1/2"
  >
    <Glyph name={isPlaying ? 'stop' : 'play'} className="size-[15px]" />
  </button>
);
