import { useEffect } from 'react';
import { unionBox } from 'oak-format/engine/model/edit/placement.js';
import type { Box } from 'oak-format/engine/model/model.js';
import { useCanvas } from '../../store/canvas';
import { layoutOf, useUi } from '../../store/ui';
import { useTimeline } from '../canvas/player/timeline-store';
import { activeCanvas } from '../canvas/registry';

/** Around the boxes, where the lines and their times go. */
const ROOM = 24;

/** The part of the drawing with these boxes; undefined when none is drawn. */
export function boxOf(ids: readonly string[], boxes: Readonly<Record<string, Box>>): Box | undefined {
  const all = unionBox(ids.flatMap((id) => boxes[id] ?? []));
  return all && { x: all.x - ROOM, y: all.y - ROOM, w: all.w + ROOM * 2, h: all.h + ROOM * 2 };
}

/** On a phone the panel leaves little of the canvas: it is for the boxes of the open trace, and the whole drawing comes back after it. */
export function useTraceView(ids: readonly string[]): void {
  const isMobile = useUi((s) => layoutOf(s).mobile);
  const bottom = useUi((s) => layoutOf(s).insets.bottom);
  const isPicking = useTimeline((s) => s.pick !== undefined);
  const isOn = isMobile && !isPicking && ids.length > 0;
  useEffect(() => {
    if (!isOn) return;
    const { nodeBoxes, groupBoxes } = useCanvas.getState();
    const box = boxOf(ids, { ...groupBoxes, ...nodeBoxes });
    if (box) activeCanvas()?.fitBox?.(box);
  }, [isOn, bottom]);
  useEffect(() => (isOn ? () => useCanvas.getState().requestFit() : undefined), [isOn]);
}
