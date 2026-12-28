import { DOCK, RAISED, useLayout, useUi } from '../../../store/ui';
import { usePlayer } from './store';

/** What a second row adds to the dock. */
const ROW = 48;
/** From this width on, the player has one row; a phone that is on its side has no height for two. */
const ONE_ROW = 720;
const ONE_ROW_PHONE = 640;
/** Less than this, what is not a must goes to the end of the second row. */
const TINY = 366;
/** The padding of the dock at both sides. */
const PADDING = 12;
/** All the controls in a row. */
const WHOLE = 840;
/** The most that two rows take where there is more. */
const TWO_ROWS = 560;
/** The zoom, and the pages at the other side when they stand beside the dock. */
const PILLS = 560;

export interface DockShape {
  rows: 1 | 2;
  isTiny: boolean;
  /** What the controls take in two rows, and the most that they can take in one. */
  width: number;
  /** The player is wider than the tools: the pages and the zoom, which were beside the dock, go over it. */
  raises: boolean;
  /** How much more it covers of the canvas than the dock with the tools. */
  extra: number;
}

/** Whether the pages and the zoom go now over the dock because of the player. */
export function useRaisedByPlayer(): boolean {
  const { raises } = useDockShape();
  return usePlayer((s) => s.preset !== undefined) && raises;
}

/** The height of the dock now. */
export function useDockHeight(): number {
  const { rows } = useDockShape();
  return DOCK + (usePlayer((s) => s.preset !== undefined) && rows === 2 ? ROW : 0);
}

/** The shape of the dock while something plays. */
export function useDockShape(): DockShape {
  const { mobile, raised, roomLeft, roomRight } = useLayout();
  const room = useUi((s) => s.viewport) - roomLeft - roomRight;
  const isTwo = room < (mobile ? ONE_ROW_PHONE : ONE_ROW);
  const raises = !raised && room < WHOLE + PILLS;
  const most = room - PADDING;
  const width = isTwo ? (mobile ? most : Math.min(most, TWO_ROWS)) : most - (raised || raises ? 0 : PILLS);
  return { rows: isTwo ? 2 : 1, isTiny: isTwo && room < TINY, width, raises, extra: (isTwo ? ROW : 0) + (raises ? RAISED : 0) };
}
