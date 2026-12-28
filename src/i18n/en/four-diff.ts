import type { FourChangeKind } from '../../model/four-diff.js';
import type { fourDiffEs } from '../es/four-diff.js';

const NAMES: Readonly<Record<FourChangeKind, string>> = { values: 'constant', templates: 'template', transitions: 'transition', effects: 'effect', packages: 'package' };

export const fourDiffEn: typeof fourDiffEs = {
  added: (kind, name) => `${NAMES[kind]} ${name} added`,
  removed: (kind, name) => `${NAMES[kind]} ${name} deleted`,
  changed: (kind, name) => `${NAMES[kind]} ${name} changed`,
  value: (name, from, to) => `constant ${name}: "${from}" → "${to}"`,
  packageVersion: (name, from, to) => `package ${name}: version ${from} → ${to}`,
  inPage: (page, change) => `page ${page}: ${change}`,
  parts: {
    palette: 'palette',
    colors: 'colours',
    styles: 'styles',
    motions: 'animations',
    packets: 'data packets',
    icons: 'icons',
    values: 'constants',
    templates: 'templates',
    transitions: 'transitions',
    effects: 'effects',
  },
};
