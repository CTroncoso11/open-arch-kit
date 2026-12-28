import { playTexts } from 'oak-format/engine/i18n/play.js';
import type { BriefThing } from '../../../src/scene/brief.ts';

function lineOf(thing: BriefThing): string {
  const t = playTexts().brief;
  if (thing.kind === 'motion') return t.motion(thing.name, thing.ms);
  if (thing.kind === 'carry') return t.carry(thing.ms);
  return t.action(thing.step + 1, t.actions[thing.kind], thing.ms);
}

/** One line for each different thing that a file shows badly. */
export const briefLines = (things: readonly BriefThing[]): string[] => [...new Set(things.map(lineOf))];
