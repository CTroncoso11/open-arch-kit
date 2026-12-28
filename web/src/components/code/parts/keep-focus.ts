import type { SyntheticEvent } from 'react';

const stay = (e: SyntheticEvent): void => e.preventDefault();

/** A press on these controls leaves the focus, and the keyboard of a phone, where the person writes. */
export const KEEPS_FOCUS = { onPointerDown: stay, onMouseDown: stay };
