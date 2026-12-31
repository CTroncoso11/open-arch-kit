import { counted } from 'oak-format/engine/i18n/counted.js';
import type { reviewEs } from '../es/review-panel.js';

const findings = (n: number): string => counted(n, 'finding', 'findings');

export const reviewEn: typeof reviewEs = {
  button: (n, worst) => `Visual review: ${findings(n)}, the worst is ${worst}`,
  checking: 'Looking at the drawing…',
  count: findings,
  fine: 'Everything looks right.',
  incomplete: 'Not everything could be checked:',
  pending: (reason, count) => (count > 1 ? `${reason} (${count} times)` : reason),
  failed: 'The drawing could not be checked.',
  notHere: 'This page cannot be checked here.',
  again: 'Check again',
  list: 'Findings',
  drawing: 'the whole drawing',
  severity: { critical: 'Critical', high: 'High', medium: 'Medium', info: 'Advice' },
  worst: { critical: 'critical', high: 'high', medium: 'medium', info: 'a piece of advice' },
  more: (n) => `Show ${n} more`,
  moreOf: (n, severity) => `Show ${n} more of ${severity}`,
  fix: 'Fix',
  fixOf: (message) => `Fix: ${message}`,
  fixAll: 'Fix all',
  proposal: {
    title: 'Proposed fix',
    searching: 'Looking for a fix…',
    changes: (names) => `Changes: ${names}`,
    counts: (before, after) => `${findings(before)} → ${after}`,
    again: 'The diagram changed. This fix is a new one: look at it before you apply it.',
    none: 'There is no automatic fix.',
    failed: 'The search for a fix did not work.',
    apply: 'Apply',
    cancel: 'Cancel',
    close: 'Close',
    applied: 'Fix applied',
    left: (n) => (n === 1 ? '1 is still not fixed:' : `${n} are still not fixed:`),
    reasons: {
      manual: 'A person placed this line by hand, so it stays as it is.',
      'no-way': 'No change was found that makes it better.',
      'not-supported': 'This has to be changed by hand.',
      budget: 'The search got to its limit.',
      time: 'The time ran out before a fix was found.',
    },
    relay: 'Let Oak lay this line again',
    relayOf: (names) => `Let Oak lay ${names} again`,
  },
};
