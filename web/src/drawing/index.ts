import { createDrawing } from './client';
import { DEPS } from './deps';

export const drawing = createDrawing(DEPS);

export const afterFirstPaint = (work: () => void): void => {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(work, 0));
  else setTimeout(work, 0);
};

if (import.meta.env.MODE !== 'test') afterFirstPaint(() => drawing.start());
