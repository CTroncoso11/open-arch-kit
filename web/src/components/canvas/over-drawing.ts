import { useEffect, useRef } from 'react';
import { useCanvas } from '../../store/canvas';
import { isElement } from './dom';
import { clearLayer, type LayerName } from './overlay';
import { activeCanvas } from './registry';
import { CLS } from './svg-names';

/** What the editor draws over it, and how the pieces look: only the class of the whole drawing says something, that it plays. */
const isOurs = ({ target, attributeName }: MutationRecord): boolean => isElement(target) && (target.closest(`.${CLS.overlay}`) !== null || (attributeName === 'class' && target.localName !== 'svg'));

/** Keeps something in a layer of the editor over the drawing, also while a box is dragged. `said` tells one content from another. */
export function useOverDrawing(name: LayerName, draw: (svg: SVGSVGElement) => void, said: string): void {
  const drawn = useCanvas((s) => s.nodeBoxes);
  const zoom = useCanvas((s) => s.zoom);
  const latest = useRef(draw);
  latest.current = draw;
  useEffect(() => {
    const svg = activeCanvas()?.svg();
    if (!svg) return;
    let frame = 0;
    const now = (): void => {
      frame = 0;
      latest.current(svg);
    };
    now();
    // The zoom is said when the view starts to glide: the sizes are those of where it stops.
    let isOver = false;
    for (const glide of svg.ownerDocument.body.getAnimations?.() ?? []) void glide.finished.then(() => !isOver && now(), () => undefined);
    const watch = new MutationObserver((changes) => {
      if (frame === 0 && !changes.every(isOurs)) frame = requestAnimationFrame(now);
    });
    watch.observe(svg, { subtree: true, childList: true, attributes: true, attributeFilter: ['d', 'transform', 'data-x', 'data-y', 'class'] });
    return () => {
      isOver = true;
      watch.disconnect();
      cancelAnimationFrame(frame);
      clearLayer(svg, name);
    };
  }, [name, said, drawn, zoom]);
}
