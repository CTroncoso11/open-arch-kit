import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { AnimateStep } from 'oak-format/engine/motion/types.js';
import { useCanvas } from '../../../store/canvas';
import { activeCanvas } from '../registry';
import { saidMoved, type ActionRows } from './ActionList';
import { actionAt, type ActionPlace } from './action-tree';
import { moveAction } from './edit-action';
import { outlineStep } from './step-elements';
import { namedBy, outlineTargets } from './targets';
import { useTimeline } from './timeline-store';
import { useActionDrag } from './useActionDrag';
import type { Pieces } from './usePieces';

type Draw = (svg: SVGSVGElement) => void;

/** Outlines on the canvas what `draw` finds while it is given, again after every new drawing. */
function useOutline(draw: Draw | undefined): void {
  const drawn = useCanvas((s) => s.nodeBoxes);
  useEffect(() => {
    const svg = activeCanvas()?.svg();
    if (!svg || !draw) return;
    draw(svg);
    return () => outlineStep(svg, undefined);
  }, [draw, drawn]);
}

/** What the lists of actions inside `root` share: their drag, the focus that goes with an action, and the outline of the one under the pointer (else what `rest` draws). */
export function useActionRows(root: RefObject<HTMLElement | null>, steps: readonly AnimateStep[], { index }: Pieces, say: (words: string) => void, rest?: Draw): Pick<ActionRows, 'drag' | 'onPoint' | 'onMoved'> {
  const [pointed, onPoint] = useState<ActionPlace>();
  // The bar that asks for pieces outlines what is picked in the same layer.
  const picking = useTimeline((s) => s.pick !== undefined);
  const draw = useMemo((): Draw | undefined => {
    const action = picking || !pointed ? undefined : actionAt(steps[pointed.step]?.actions, pointed.path);
    return action ? (svg) => outlineTargets(svg, namedBy(action), index) : rest;
  }, [picking, pointed, steps, index, rest]);
  useOutline(draw);

  const movedTo = useRef<ActionPlace>(undefined);
  const onMoved = (to: ActionPlace, words: string): void => {
    movedTo.current = to;
    useTimeline.getState().openStep(to.step);
    onPoint(undefined);
    say(words);
  };
  useLayoutEffect(() => {
    const to = movedTo.current;
    if (!to) return;
    movedTo.current = undefined;
    root.current?.querySelector<HTMLElement>(`[data-action-list="${to.step}"] [data-action="${to.path.join('.')}"] [data-action-main]`)?.focus();
  });
  const drag = useActionDrag(root, steps, (from, to) => {
    if (!moveAction(from, to)) return;
    useTimeline.getState().choose(undefined);
    onMoved(to, saidMoved(to));
  });
  return { drag, onPoint, onMoved };
}
