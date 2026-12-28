import type { WheelEvent } from 'react';

/** A wheel that only goes up and down moves a row that goes sideways. */
export const scrollSideways = (e: WheelEvent<HTMLElement>): void => {
  if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY;
};
