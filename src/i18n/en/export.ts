import type { exportEs } from '../es/export.js';

export const exportEn: typeof exportEs = {
  badName: (name: string) => `The file name "${name}" is not valid: it cannot be empty or have "/" or "\\". Choose the folder with the output folder.`,
  largePng: 'The PNG is too large or its data is not complete.',
};
