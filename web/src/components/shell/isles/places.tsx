import type { CSSProperties, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import { DOCK, EDGE, ISLE, PHONE_EDGE, useLayout, type Layout } from '../../../store/ui';
import { useCurrentFile } from '../../../store/workspace';
import { useDockHeight, useRaisedByPlayer } from '../../canvas/player/dock-shape';

/** `dock` is the height of the dock now: the player can take two rows. */
type PillLayout = Layout & { dock?: number };

const overDock = (dock = DOCK): number => EDGE + dock + EDGE;

/** The layout as the pages and the zoom need it: the player is wider than the tools and can send them over the dock. */
export function usePillLayout(): PillLayout {
  const layout = useLayout();
  const isRaised = useRaisedByPlayer();
  const dock = useDockHeight();
  return { ...layout, raised: layout.raised || isRaised, dock };
}

/** Where the pages and the zoom stand: beside the dock, or over it when there is no width. */
export const pillBottom = ({ raised, dock }: PillLayout): number => (raised ? overDock(dock) : EDGE);

/** The first height that neither the dock nor the pills cover. */
export const aboveDock = ({ raised, dock }: PillLayout): number => overDock(dock) + (raised ? ISLE + EDGE : 0);

/** What hides the pages and the zoom of a phone: a sheet or the player is in their place. */
export const PILL_ON_PHONE = 'in-data-playing:hidden in-data-sheet:hidden';

/**
 * The place of a toast: over the dock, in the middle of the free room; at the bottom of the home, which has neither.
 * With a panel open on a phone, over the island with the name. `away` is the room for another toast before it.
 */
export function useToastPlace(away = 0): CSSProperties {
  const layout = usePillLayout();
  const hasFile = useCurrentFile() !== undefined;
  if (!hasFile) return { bottom: EDGE + away, left: '50%' };
  if (layout.hasPanel) return { top: EDGE + away, left: PHONE_EDGE, translate: 'none' };
  return { bottom: aboveDock(layout) + away, left: `calc(50% + ${(layout.roomLeft - layout.roomRight) / 2}px)` };
}

export type NoticeTone = 'bad' | 'warn' | 'note';

const TONES: Record<NoticeTone, string> = {
  bad: 'border-[#ebbfcb] bg-risk-soft text-risk',
  warn: 'border-[#e6d694] bg-prop-soft text-[#5e4a00]',
  note: 'border-[#ebc9ae] bg-[#fbeadc] text-blue',
};

/** One notice of the stack. */
export const noticeClass = (tone: NoticeTone, extra = ''): string =>
  `pointer-events-auto flex max-w-full animate-grow flex-wrap items-center justify-center gap-x-3 gap-y-1.5 rounded-[18px] border px-4 py-1.5 text-center text-xs shadow-isle ${TONES[tone]} ${extra}`;

/** The element of the stack, for notices of code that loads apart. */
const useNoticeSlot = create<{ element: HTMLElement | null }>()(() => ({ element: null }));
const holdSlot = (element: HTMLElement | null): void => useNoticeSlot.setState({ element });

export const NoticeSlot = (): ReactNode => <div ref={holdSlot} className="contents" />;

/** Puts its children in the stack of notices; with no diagram open there is no stack. */
export function InNotices({ children }: { children: ReactNode }) {
  const element = useNoticeSlot((s) => s.element);
  return element && createPortal(children, element);
}
