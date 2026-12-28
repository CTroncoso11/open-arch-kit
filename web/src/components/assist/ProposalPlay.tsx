import { useCallback, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Box } from 'oak-format/engine/model/model.js';
import { collabTexts } from '../../../../src/i18n/collab.ts';
import { frameOf } from '../canvas/page-frame';
import { PlaybackFrame } from '../canvas/player/PlaybackFrame';
import { PlayerError, PlayerWait } from '../canvas/player/PlayerNotes';
import { PlayPaper } from '../canvas/player/PlayPaper';
import { presetOf } from '../canvas/player/round';
import { animateOf } from '../canvas/player/step-elements';
import { stillCamera } from '../canvas/player/still-camera';
import { usePlayedSvg } from '../canvas/player/usePlayedSvg';
import type { ProposalView } from './proposal-view';

/** The animation that a proposal would leave, over the canvas. The player of the dock plays only the document. */
export function ProposalPlay({ view: { text, page, change } }: { view: ProposalView }) {
  const preset = presetOf(animateOf(change.after?.animate), change.after?.type);
  const { url, timeline, error, loading } = usePlayedSvg(preset, 0, { instead: { text, page } });
  const [seen, setSeen] = useState<{ of: string; frame: Box | undefined }>();
  const shown = useRef<Document>(null);
  const drawn = useCallback(() => shown.current?.querySelector<SVGSVGElement>('svg') ?? undefined, []);
  const t = collabTexts().proposalView;

  const onShown = (loaded: Document | null): void => {
    shown.current = loaded;
    const svg = drawn();
    if (!svg || url === undefined) return;
    stillCamera(svg);
    setSeen({ of: url, frame: frameOf(svg) });
  };
  const bench = document.querySelector('[data-workbench]');
  if (!bench) return null;
  return createPortal(
    <section aria-label={t.playing} aria-busy={loading} className="absolute inset-0 z-20 overflow-hidden">
      <PlayPaper frame={seen?.of === url ? seen?.frame : undefined} isReady={url !== undefined} drawn={drawn}>
        <div className="absolute inset-0">{url && <PlaybackFrame key={url} url={url} title={t.playing} timeline={timeline} speed={1} onShown={onShown} onReady={() => undefined} />}</div>
      </PlayPaper>
      {loading && <PlayerWait />}
      {error && <PlayerError text={t.playFailed(error)} />}
    </section>,
    bench,
  );
}
