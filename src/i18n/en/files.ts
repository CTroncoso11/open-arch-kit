import type { filesEs } from '../es/files.js';

export const filesEn: typeof filesEs = {
  noBrowser: 'Chrome/Edge was not found. Set CHROME_PATH.',
  notOnPage: (selector) => `${selector} was not found on the page.`,
  noFrames: 'There are no frames for the video.',
  notComparable: (path) => `${path}: the diagram to compare must be .json or .oak.`,
};
