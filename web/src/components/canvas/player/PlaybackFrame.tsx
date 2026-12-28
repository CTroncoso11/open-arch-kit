import { useEffect, useRef, useState } from 'react';
import type { PlayedTimeline } from 'oak-format/engine/motion/types.js';
import { Playback } from './playback';

export interface PlaybackFrameProps {
  /** A `blob:` address of this page: that is what lets the player reach the animations inside. */
  url: string;
  title: string;
  timeline: PlayedTimeline | undefined;
  /** The step it starts at. */
  from?: number | undefined;
  speed: number;
  /** The page is loaded, with its drawing. */
  onShown: (page: Document | null) => void;
  onReady: (playback: Playback) => void;
}

/** The animated drawing in a page of its own. It takes the origin of the editor so that its time can be moved, and runs no scripts. */
export function PlaybackFrame({ url, title, timeline, from, speed, onShown, onReady }: PlaybackFrameProps) {
  const [shown, setShown] = useState(false);
  const animations = useRef<readonly Animation[]>([]);

  useEffect(() => {
    // The playback reads its time from them, so it goes at their pace.
    for (const animation of animations.current) animation.playbackRate = speed;
  }, [speed, shown]);

  const start = (page: Document | null): void => {
    setShown(true);
    onShown(page);
    if (!page || typeof page.getAnimations !== 'function' || !timeline) return;
    animations.current = page.getAnimations();
    const playback = new Playback(page, timeline);
    const first = from === undefined ? undefined : timeline.steps[from];
    if (first) playback.seek(first.startMs);
    onReady(playback);
  };

  return (
    <iframe
      src={url}
      sandbox="allow-same-origin"
      title={title}
      tabIndex={-1}
      onLoad={(e) => start(e.currentTarget.contentDocument)}
      className={`pointer-events-none absolute inset-0 size-full border-0 bg-transparent [color-scheme:normal] ${shown ? '' : 'invisible'}`}
    />
  );
}
