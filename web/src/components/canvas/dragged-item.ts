import type { PaletteItem } from 'oak-format/engine/model/model.js';

let item: PaletteItem | undefined;

/** The palette item being dragged: the browser hides what a drag carries until it is dropped. */
export const draggedItem = (): PaletteItem | undefined => item;
export const setDraggedItem = (next: PaletteItem | undefined): void => {
  item = next;
};
