import type { assistAskEs } from '../es/assist-ask.js';

export const assistAskEn: typeof assistAskEs = {
  imagesLeftOut: 'The chosen model cannot see images: it did this without the ones you attached.',
  unchecked: (reason) => `The result could not be checked: ${reason}`,
};
