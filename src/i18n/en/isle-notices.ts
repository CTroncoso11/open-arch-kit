import type { islesNoticesEs } from '../es/isle-notices.js';

export const islesNoticesEn: typeof islesNoticesEs = {
  deletedIn: (when: string) => `Deleted ${when}`,
  signInToKeep: 'Sign in to keep it',
  show: 'Show the notice',
  hide: 'Hide the notice',
};
