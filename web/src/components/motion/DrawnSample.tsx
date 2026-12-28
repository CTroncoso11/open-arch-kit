import { useEffect, useState } from 'react';
import { fourPanelTexts } from '../../../../src/i18n/four-panel.ts';
import type { Action } from 'oak-format/engine/model/scene/data.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { errorText } from '../../api/errors';
import { makePlayable } from '../canvas/player/played';
import { sampleDoc } from './sample-doc';

const texts = fourPanelTexts().effects;
/** While a person drags a value the sample waits: a drawing for each step would be late. */
const WAIT_MS = 250;

interface DrawnSampleProps {
  actions: readonly Action[];
  definitions: Definitions;
  /** Without it, the end of the actions stays still. */
  playing: boolean;
  label: string;
  className?: string;
}

/** Plays some actions on a small drawing, as they are in a page: with the sparks, the rings and the light that only a drawing has. */
export function DrawnSample({ actions, definitions, playing, label, className = '' }: DrawnSampleProps) {
  const [drawn, setDrawn] = useState<{ url?: string; error?: string }>({});
  const doc = sampleDoc(actions, definitions);
  const text = JSON.stringify(doc);
  /** One box has wide margins in its drawing; two with their connection fill it. */
  const isAlone = Array.isArray(doc.nodes) && doc.nodes.length === 1;
  useEffect(() => {
    const abort = new AbortController();
    const timer = setTimeout(() => {
      makePlayable({ file: 'sample.json', text }, 'scene', playing ? 'full' : 'reduced', abort.signal)
        .then(({ svg }) => !abort.signal.aborted && setDrawn({ url: URL.createObjectURL(svg) }))
        .catch((err: unknown) => !abort.signal.aborted && setDrawn({ error: errorText(err) }));
    }, WAIT_MS);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [text, playing]);
  const { url, error } = drawn;
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);
  return (
    <div data-playing={playing} aria-busy={url === undefined && error === undefined} className={`grid grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] place-items-center overflow-hidden rounded-sm border border-line bg-[#fff] text-xs text-muted ${className}`}>
      {url !== undefined && <img src={url} alt={label} className={`size-full object-contain ${isAlone ? 'scale-135' : ''}`} />}
      {error !== undefined && <p className="m-0 px-3 text-center">{texts.sampleFailed(error)}</p>}
    </div>
  );
}
