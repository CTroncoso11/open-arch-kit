import type { dataPressesEs } from '../es/data-presses.js';

export const dataPressesEn: typeof dataPressesEs = {
  tableInstead: (name: string, box: string, before: string) => `${box} shows ${name} in place of ${before}.`,
  tableReplaced: (name: string) => `This page has its own table ${name}, and its boxes show that one.`,
};
