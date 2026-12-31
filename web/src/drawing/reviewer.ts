import { createDrawing } from './client';
import { DEPS } from './deps';

/** The visual review has a worker of its own, which starts with the first look: a long search never makes the canvas wait. */
export const reviewer = createDrawing({ ...DEPS, freesOnAbort: true });
