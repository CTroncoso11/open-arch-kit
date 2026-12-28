import { useLayoutEffect, useState } from 'react';
import { useAssist } from '../../store/assist';
import { EDGE, ISLE, useLayout, useUi } from '../../store/ui';
import type { CardPlace } from '../shell/panels/PanelCard';

const WIDTH = 380;

/** Beside the rail and whatever is open on the right; over the drawer when the window has no width for both. */
export function usePlace(): CardPlace {
  const { device, side, sideWidth, roomRight, insets } = useLayout();
  const viewport = useUi((s) => s.viewport);
  const beside = roomRight + (device === 'desktop' ? ISLE + EDGE : 0) + (side === 'drawer' ? sideWidth + EDGE : 0);
  return { offset: beside + WIDTH + EDGE > viewport ? EDGE : beside, top: insets.top, bottom: insets.bottom, width: WIDTH };
}

/** How much of the right of an element is under the assistant, which on a phone is not open at the same time. */
export function useCovered(el: HTMLElement | null): number {
  const { offset, width } = usePlace();
  const isOpen = useAssist((s) => s.open);
  const { mobile } = useLayout();
  const viewport = useUi((s) => s.viewport);
  const edge = isOpen && !mobile ? viewport - offset - width - EDGE : viewport;
  const [covered, setCovered] = useState(0);
  useLayoutEffect(() => {
    if (!el) return;
    const measure = (): void => setCovered(Math.max(0, Math.round(el.getBoundingClientRect().right - edge)));
    measure();
    if (typeof ResizeObserver !== 'function') return;
    const sizes = new ResizeObserver(measure);
    sizes.observe(el);
    return () => sizes.disconnect();
  }, [el, edge]);
  return covered;
}
