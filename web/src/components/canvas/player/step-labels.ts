import { useMemo } from 'react';
import { buildTimeline, motionGraph } from 'oak-format/engine/motion/index.js';
import type { MotionPreset, PlayedTimeline } from 'oak-format/engine/motion/types.js';
import { useParsedDoc } from '../../../store/doc';
import { usePreview } from '../../../store/preview';
import { useWorkspace } from '../../../store/workspace';
import { useDefinitions } from '../../styles/look';
import { activeCanvas } from '../registry';
import { animateOf, elementNamer } from './step-elements';

/** The name of each step of the animation of the diagram: its own, or those of the elements that it shows. */
export function useStepLabels(preset: MotionPreset | undefined, timeline: PlayedTimeline | undefined): readonly string[] {
  const doc = useParsedDoc();
  const html = usePreview((s) => s.html);
  const vocab = useWorkspace((s) => s.vocab);
  const { values } = useDefinitions();
  return useMemo(() => {
    if (!timeline) return [];
    const own = timeline.steps.map(({ label }) => label ?? '');
    if (!doc || html === undefined || preset === undefined || own.every((label) => label !== '')) return own;
    const { steps } = buildTimeline(motionGraph(html), animateOf(doc.animate), preset);
    if (steps.length !== own.length) return own;
    const nameOf = elementNamer(doc, vocab, activeCanvas()?.svg(), values);
    return own.map((label, i) => label || (steps[i]?.nodes ?? []).flatMap((key) => nameOf(key) ?? []).join(', '));
  }, [doc, html, vocab, values, preset, timeline]);
}
