import type { codeColorEs } from '../es/code-color.js';

export const codeColorEn: typeof codeColorEs = {
  title: 'Color wheel',
  hue: 'Hue',
  shade: 'Strength and light',
  shadeNow: (strong, light) => `strength ${strong}%, light ${light}%`,
  color: 'Color',
  where: 'Where it changes',
  everywhere: (name, uses) => (uses > 1 ? `All “${name}” (${uses} places)` : `All “${name}”`),
  here: 'Only here',
  beforeAndNow: 'Before and now',
  known: 'Ready colors',
  back: 'Undo',
  save: 'Save with a name',
  done: 'Done',
};
