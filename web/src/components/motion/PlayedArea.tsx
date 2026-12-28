import { useState, type ReactNode } from 'react';
import { motionPanelTexts } from '../../../../src/i18n/motion-panel.ts';
import { motionIsFull, useUi } from '../../store/ui';
import { Glyph } from '../ui/Glyph';
import { IconButton } from '../ui/IconButton';

const t = motionPanelTexts();

/** The sample of an editor, which stays on top while its fields go under it, and its button. With less motion it starts still. */
export function PlayedArea({ children }: { children: (playing: boolean) => ReactNode }) {
  const calm = !motionIsFull(useUi((s) => s.motion));
  const [stopped, setStopped] = useState<boolean>();
  const playing = !(stopped ?? calm);
  return (
    <div className="sticky -top-3 z-20 bg-white px-3.5 pt-3 pb-2">
      <div className="relative">
        {children(playing)}
        {/* The paper of the sample is white also in the dark: the button brings its own ground. */}
        <IconButton label={playing ? t.pause : t.play} className="absolute right-1.5 bottom-1.5 bg-white! shadow-isle hover:bg-soft!" onClick={() => setStopped(playing)}>
          <Glyph name={playing ? 'pause' : 'play'} className="size-4" />
        </IconButton>
      </div>
    </div>
  );
}
