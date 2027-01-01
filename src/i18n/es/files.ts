export const filesEs = {
  noBrowser: 'No encontré Chrome/Edge. Define CHROME_PATH.',
  notOnPage: (selector: string) => `No encontré ${selector} en la página.`,
  noFrames: 'No hay cuadros para el video.',
  notComparable: (path: string) => `${path}: el diagrama para comparar debe ser .json o .oak.`,
};
