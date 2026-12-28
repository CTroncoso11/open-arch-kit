import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { playTexts } from 'oak-format/engine/i18n/play.js';
import type { MotionPreset } from 'oak-format/engine/motion/types.js';
import { Programs } from 'oak-format/engine/player/programs.js';
import { Stage, type StageState } from 'oak-format/engine/player/stage.js';
import { errorText } from '../../../api/errors';
import { drawing } from '../../../drawing/index';
import { withMoment, type SourceText } from '../../../export/variant';
import { useDoc } from '../../../store/doc';
import { motionIsFull, useUi } from '../../../store/ui';
import type { FirstPlay } from './store';
import type { Touchable } from './useTouchable';

const SVG_CSS = ':host{position:absolute;inset:0;display:grid;background:#fff}:host>svg,svg{width:100%;height:100%;min-width:0;min-height:0}';

/** In a shadow root the colours of the theme go on its host. */
const hosted = (svg: string): string => svg.replaceAll(':root', ':host');

export interface StageHandle {
  host: RefObject<HTMLDivElement | null>;
  stage: Stage | undefined;
  state: StageState | undefined;
  error: string | undefined;
  loading: boolean;
}

const NO_CHANGES = (): (() => void) => () => undefined;

/** The still drawing of the open file, or of one instant of its heat map. */
function useDrawn({ content, page, doc, heat }: Touchable, moment: number | undefined): { svg: string | undefined; error: string | undefined } {
  const file = useDoc((s) => s.file);
  const text = useDoc((s) => s.text);
  const [state, setState] = useState<{ svg?: string; error?: string }>({});
  useEffect(() => {
    if (!file) return;
    const abort = new AbortController();
    const at = moment === undefined ? undefined : heat?.moments[moment];
    const source: SourceText = at === undefined ? { file, text } : withMoment(file, content, page, doc, at);
    drawing.sheet({ ...source, ...(page === undefined ? {} : { page }), format: 'svg', options: { background: 'transparent' } }, abort.signal).then(
      ({ svg }) => !abort.signal.aborted && setState({ svg: hosted(svg) }),
      (err: unknown) => !abort.signal.aborted && setState({ error: errorText(err) }),
    );
    return () => abort.abort();
  }, [file, text, content, page, doc, heat, moment]);
  return { svg: state.svg, error: state.error };
}

/** The stage of the open diagram in an element of the page. `opens`: what plays at first, from the step `from`; `first`: the cases that play by themselves. */
export function useStage(touchable: Touchable, { opens, from, first: asked }: { opens: MotionPreset | undefined; from: number | undefined; first: FirstPlay | undefined }, moment: number | undefined): StageHandle {
  const host = useRef<HTMLDivElement>(null);
  const { doc } = touchable;
  const { svg, error } = useDrawn(touchable, moment);
  const motion = useUi((s) => s.motion);
  const [stage, setStage] = useState<Stage>();
  const drawn = useRef<{ stage: Stage; doc: Touchable['doc'] }>(undefined);
  const close = useCallback(() => {
    drawn.current?.stage.destroy();
    drawn.current = undefined;
  }, []);

  useEffect(() => close, [close, motion]);
  useEffect(() => {
    const at = host.current;
    if (svg === undefined || !at) return;
    const programs = new Programs(svg, doc);
    if (drawn.current?.doc === doc) {
      drawn.current.stage.use(programs);
      return;
    }
    close();
    const place = at.shadowRoot ?? at.attachShadow({ mode: 'open' });
    if (!place.querySelector('style')) {
      const style = at.ownerDocument.createElement('style');
      style.textContent = SVG_CSS;
      place.append(style);
    }
    const next = new Stage(programs, { place, calm: !motionIsFull(motion), say: playTexts().stage.tap, ...(opens ? { opens } : {}) });
    if (asked === 'all') next.playAll();
    else if (asked && 'tap' in asked) next.tap(asked.tap);
    else if (asked) next.playCase(asked.caseId);
    const start = asked && asked !== 'all' && 'caseId' in asked ? asked.from : from;
    const first = start === undefined ? undefined : next.state.timeline?.steps[start];
    if (first) next.state.playback?.seek(first.startMs);
    drawn.current = { stage: next, doc };
    setStage(next);
  }, [svg, doc, motion, opens, from, asked, close]);

  const subscribe = useCallback((listener: () => void) => stage?.subscribe(listener) ?? NO_CHANGES(), [stage]);
  const state = useSyncExternalStore(subscribe, () => stage?.state);
  return { host, stage, state, error, loading: svg === undefined && error === undefined };
}
