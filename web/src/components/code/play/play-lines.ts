import { definitionsIn } from 'oak-format/engine/model/look/definitions.js';
import { isObject } from 'oak-format/engine/model/model.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import { motionUsers } from '../../canvas/player/motion-alone';
import { lineIn, shownDiagram, type Path, type ShownDiagram } from './read-text';
import type { PlayTarget } from './target';

const hasSome = (list: unknown): boolean => Array.isArray(list) && list.length > 0;

/** The waves of the pulse have no steps in time. */
const stepsIn = ({ diagram: { animate } }: ShownDiagram): number => (isObject(animate) && animate.preset !== 'pulse' && Array.isArray(animate.steps) ? animate.steps.length : 0);

function targetsOf(shown: ShownDiagram): [Path, PlayTarget][] {
  const { diagram } = shown;
  return [
    ...(isObject(diagram.animate) ? [[['animate'], { kind: 'animation' }] satisfies [Path, PlayTarget]] : []),
    ...Array.from({ length: stepsIn(shown) }, (_, index): [Path, PlayTarget] => [['animate', 'steps', index], { kind: 'step', index }]),
    ...objects(diagram.scenarios).flatMap(({ id, steps }, at): [Path, PlayTarget][] =>
      typeof id === 'string' && hasSome(steps) ? [[['scenarios', at], { kind: 'case', id }], ...objects(steps).map((_, from): [Path, PlayTarget] => [['scenarios', at, 'steps', from], { kind: 'case', id, from }])] : [],
    ),
    ...objects(diagram.taps).flatMap(({ on, actions }, at): [Path, PlayTarget][] => (typeof on === 'string' && hasSome(actions) ? [[['taps', at], { kind: 'tap', on }]] : [])),
  ];
}

/** The names of the animations that something in the page uses. */
export const playedMotions = ({ seen }: ShownDiagram): string[] => Object.keys(definitionsIn(seen).motions ?? {}).filter((name) => motionUsers(seen, name).length > 0);

/** What the button of each line plays, by the number of the line, from 1. In a file with pages, only the lines of the one that is shown. */
export function playLinesOf(text: string, page?: string): ReadonlyMap<number, PlayTarget> {
  const lines = new Map<number, PlayTarget>();
  const shown = shownDiagram(text, page);
  if (!shown) return lines;
  /* What is written in one line with `set` is all in it: the first one is the whole. */
  const add = (line: number | undefined, target: PlayTarget): void => {
    if (line !== undefined && !lines.has(line)) lines.set(line, target);
  };
  for (const [path, target] of targetsOf(shown)) add(shown.lineOf(path), target);
  for (const name of playedMotions(shown)) add(lineIn(text, shown.motionPath(name)), { kind: 'motion', name });
  return lines;
}
