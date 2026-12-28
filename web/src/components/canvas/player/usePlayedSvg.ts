import { useEffect, useState } from 'react';
import type { PlayedTimeline } from 'oak-format/engine/motion/types.js';
import type { MotionPreset } from '../../../api/client';
import { errorText } from '../../../api/errors';
import { shownPage } from '../../../export/actions';
import { useDoc } from '../../../store/doc';
import type { Instead } from '../../../store/preview';
import { useUi } from '../../../store/ui';
import { motionSource } from './motion-alone';
import { makePlayable } from './played';

export interface PlayedSvg {
  url: string | undefined;
  timeline: PlayedTimeline | undefined;
  error: string | undefined;
}

const IDLE: PlayedSvg = { url: undefined, timeline: undefined, error: undefined };

/** One time is too short to see what an animation does. */
const MOTION_TIMES = 3;

interface Played {
  /** Only that animation of the file. */
  alone?: string | undefined;
  /** What to play in the place of the document. */
  instead?: Instead;
}

/** The animated export of the open file for a preset, ready for `PlaybackFrame`; `run` changes to make it again. */
export function usePlayedSvg(preset: MotionPreset | undefined, run: number, { alone, instead }: Played = {}): PlayedSvg & { loading: boolean } {
  const file = useDoc((s) => s.file);
  const motion = useUi((s) => s.motion);
  const [state, setState] = useState<PlayedSvg & { key: string }>({ ...IDLE, key: '' });
  const key = preset && file ? `${file}|${preset}|${run}|${motion}|${alone ?? ''}|${instead ? `${instead.page ?? ''}|${instead.text}` : ''}` : '';

  useEffect(() => {
    if (!preset || !file) return;
    const { text, page } = instead ?? { text: useDoc.getState().text, page: shownPage() };
    const abort = new AbortController();
    let url: string | undefined;
    const show = async (): Promise<void> => {
      const source = (alone === undefined ? undefined : motionSource(alone, MOTION_TIMES)) ?? { file, text };
      const { svg, timeline } = await makePlayable({ ...source, ...(page === undefined ? {} : { page }) }, preset, motion, abort.signal);
      if (abort.signal.aborted) return;
      url = URL.createObjectURL(svg);
      setState({ url, timeline, error: undefined, key });
    };
    show().catch((err: unknown) => {
      if (!abort.signal.aborted) setState({ ...IDLE, error: errorText(err), key });
    });
    return () => {
      abort.abort();
      if (url) URL.revokeObjectURL(url);
    };
    // `key` says what `instead` holds, which is another object at each render.
  }, [preset, file, key, motion, alone]);

  const { key: made, ...played } = state;
  const fresh = made === key;
  return { ...(fresh ? played : IDLE), loading: key !== '' && !fresh };
}
