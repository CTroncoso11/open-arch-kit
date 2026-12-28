import type { panelsEs } from '../es/isle-panels.js';

export const panelsEn: typeof panelsEs = {
  width: (title) => `Width of ${title.toLowerCase()}`,
  taller: 'Make the panel bigger',
  shorter: 'Make the panel smaller',
};
