import type { convertGrowthEs } from '../es/convert-growth.js';

export const convertGrowthEn: typeof convertGrowthEs = {
  pieces: (most: number) => `The text makes a diagram of more than ${most} pieces (boxes, lines, columns…), and they do not fit here. Divide it into pages or into several diagrams.`,
  letters: 'The text repeats a long name or label so many times that the diagram does not fit. Make that name shorter, or use fewer lines.',
  steps: 'The text uses its own definitions (classes, constants, tags) so many times that it cannot be read. Use fewer, or write the values directly.',
  tooDeep: (most: number) => `The diagram has more than ${most} levels, one element inside another. Use fewer levels.`,
};
