import { layoutOf, useUi } from '../../../store/ui';
import { useAnimationPanel } from './store';
import type { Selection } from '../../../store/selected';

let ofStep: Selection | undefined;

/** Marks a selection as the one that shows a step, and not one that a person made in the drawing. */
export function markAsStep<S extends Selection>(selection: S): S {
  ofStep = selection;
  return selection;
}

/** While the steps are edited their pieces are only shown: the handles would lie over the boxes beside them, which are pressed too. On a phone no selection has the room. */
export const isOutlineOnly = (selection: Selection): boolean => useAnimationPanel.getState().open && (selection === ofStep || layoutOf(useUi.getState()).mobile);
