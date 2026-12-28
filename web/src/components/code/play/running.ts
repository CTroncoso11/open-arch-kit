import { definitionsIn } from 'oak-format/engine/model/look/definitions.js';
import { actionKeys, walkActions } from 'oak-format/engine/model/scene/walk.js';
import { motionGraph } from 'oak-format/engine/motion/index.js';
import type { AnimateStep, MotionPreset, PlayedTimeline } from 'oak-format/engine/motion/types.js';
import { casesIn, tapsIn, withEditedSteps, type EditedPlace } from '../../canvas/player/edited-case';
import { lengthOf, type Defined } from '../../canvas/player/bars';
import { roundOf, roundSourceOf, timesOf, writtenOf, type RoundStep } from '../../canvas/player/round';
import { animateOf } from '../../canvas/player/step-elements';
import { withPackages } from '../../styles/seen';
import type { Path, ShownDiagram } from './read-text';

/* When each line of the code plays, in the time of what is on screen. */

export interface LineSpan {
  line: number;
  startMs: number;
  endMs: number;
}

export const NO_LINES: ReadonlySet<number> = new Set();

export function linesAt(spans: readonly LineSpan[], ms: number): ReadonlySet<number> {
  const found = spans.flatMap(({ line, startMs, endMs }) => (ms >= startMs && ms < endMs ? [line] : []));
  return found.length === 0 ? NO_LINES : new Set(found);
}

export const sameLines = (a: ReadonlySet<number>, b: ReadonlySet<number>): boolean => a.size === b.size && [...a].every((line) => b.has(line));

export interface PlayedSteps {
  /** Undefined for the animation of the diagram. */
  place: EditedPlace | undefined;
  preset: MotionPreset;
  /** What the player says of its steps, for when the drawing cannot be read. */
  timeline?: PlayedTimeline;
}

interface WrittenSteps {
  /** The line of the steps that nobody wrote: those that the animation makes by itself. */
  owner: Path;
  stepPath: (index: number) => Path;
}

/** Undefined for a case or a tap that the text does not have. */
function writtenSteps({ diagram }: ShownDiagram, place: EditedPlace | undefined): WrittenSteps | undefined {
  if (!place) return { owner: ['animate'], stepPath: (index) => ['animate', 'steps', index] };
  const isCase = place.kind === 'case';
  const at = isCase ? casesIn(diagram).findIndex(({ id }) => id === place.id) : tapsIn(diagram).findIndex(({ on }) => on === place.id);
  if (at < 0) return undefined;
  const owner: Path = [isCase ? 'scenarios' : 'taps', at];
  return { owner, stepPath: (index) => (isCase ? [...owner, 'steps', index] : owner) };
}

function actionSpans(step: AnimateStep, round: RoundStep, defined: Defined, lineOf: (keys: Path) => number | undefined): LineSpan[] {
  const times = timesOf(round);
  return walkActions(step.actions).flatMap(({ action, path }) => {
    const time = times.get(path.join('.'));
    const line = lineOf(actionKeys(path));
    if (!time || line === undefined) return [];
    // The round can be stretched, and its waits with it.
    const naturalMs = lengthOf(action, defined);
    const waits = naturalMs > 0 ? (action.delayMs ?? 0) / naturalMs : 0;
    return [{ line, startMs: time.startMs + (time.endMs - time.startMs) * waits, endMs: time.endMs }];
  });
}

/** `html` is the drawing on the canvas, with which the round is counted. */
export function lineSpans(shown: ShownDiagram, { place, preset, timeline }: PlayedSteps, html: string | undefined): LineSpan[] {
  const written = writtenSteps(shown, place);
  if (!written) return [];
  const doc = withEditedSteps(shown.seen, place);
  const effects = writtenOf(shown.file, shown.page, place);
  // The steps as they are written: those that are drawn have the actions of an effect in the place of its `run`.
  const spec = { ...animateOf((effects?.diagram ?? doc).animate), preset };
  const counted = html === undefined ? [] : roundOf(roundSourceOf(html, motionGraph(html), doc, preset, effects), spec).steps;
  const rounds: RoundStep[] = counted.length > 0 ? counted : (timeline?.steps ?? []).map((step) => ({ nodes: [], edges: [], ...step }));
  const defined = effects ? withPackages(effects.shared) : definitionsIn(doc);
  return rounds.flatMap((round, index) => {
    const step = preset === 'pulse' ? undefined : spec.steps?.[index];
    const at = step ? written.stepPath(index) : written.owner;
    const line = shown.lineOf(at);
    return [
      ...(line === undefined ? [] : [{ line, startMs: round.startMs, endMs: round.startMs + round.holdMs }]),
      ...(step ? actionSpans(step, round, defined, (keys) => shown.lineOf([...at, ...keys])) : []),
    ];
  });
}
