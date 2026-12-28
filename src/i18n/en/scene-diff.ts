import { counted } from 'oak-format/engine/i18n/counted.js';
import type { sceneDiffEs } from '../es/scene-diff.js';

export const sceneDiffEn: typeof sceneDiffEs = {
  motions: (names) => `${names.length === 1 ? 'own animation' : 'own animations'} ${names.join(', ')}`,
  packets: (names) => `${names.length === 1 ? 'packet' : 'packets'} ${names.join(', ')}`,
  icons: (names) => `${names.length === 1 ? 'icon' : 'icons'} ${names.join(', ')}`,
  animation: (parts) => `animation: ${parts}`,
  shape: 'shape',
  words: {
    steps: {
      added: (n) => counted(n, 'new step', 'new steps'),
      removed: (n) => counted(n, 'step goes away', 'steps go away'),
      changed: (n) => counted(n, 'step changes', 'steps change'),
    },
    packets: {
      added: (n) => counted(n, 'new data packet', 'new data packets'),
      removed: (n) => counted(n, 'data packet goes away', 'data packets go away'),
      changed: (n) => counted(n, 'data packet changes', 'data packets change'),
    },
    motions: {
      added: (n) => counted(n, 'new movement', 'new movements'),
      removed: (n) => counted(n, 'movement goes away', 'movements go away'),
      changed: (n) => counted(n, 'movement changes', 'movements change'),
    },
    icons: {
      added: (n) => counted(n, 'new own icon', 'new own icons'),
      removed: (n) => counted(n, 'own icon goes away', 'own icons go away'),
      changed: (n) => counted(n, 'own icon changes', 'own icons change'),
    },
    settings: 'it plays in another way',
  },
};
