import type { islePlayerEs } from '../es/isle-player.js';

export const islePlayerEn: typeof islePlayerEs = {
  step: (index, count) => `${index} of ${count}`,
  repeat: 'Replay',
  speed: (times) => `Speed: ${times}`,
  times: (speed) => `${speed}×`,
  more: 'Show the options',
  less: 'Hide the options',
};
