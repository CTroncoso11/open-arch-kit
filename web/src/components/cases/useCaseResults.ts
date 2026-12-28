import { useMemo } from 'react';
import { resolvedView } from 'oak-format/engine/model/look/resolve.js';
import type { ResolvedDoc } from 'oak-format/engine/model/look/resolve.js';
import type { CaseResult } from 'oak-format/engine/player/programs.js';
import { compileScenario, readScene, sceneSourceOf, scenariosIn } from 'oak-format/engine/scene/index.js';
import { answerOf, type ScenarioRound, type ScenarioSteps } from 'oak-format/engine/scene/scenario.js';
import { useDoc, useFileDoc } from '../../store/doc';
import { usePreview } from '../../store/preview';
import { actionAt, type ActionPlace } from '../canvas/player/action-tree';

export interface CaseAnswer extends CaseResult {
  /** The packet that says it. */
  by?: ActionPlace;
}
export type CaseResults = ReadonlyMap<string, CaseAnswer>;
const NOTHING: CaseResults = new Map();

function answeredBy({ steps }: ScenarioSteps, { arrivals, trips }: ScenarioRound): ActionPlace | undefined {
  const answer = answerOf(arrivals);
  if (!answer) return undefined;
  const trip = trips.findLast(({ startMs, durationMs, step, action: path }) => {
    const action = actionAt(steps[step]?.actions, path);
    return startMs === answer.startMs && startMs + durationMs === answer.atMs && action?.do === 'send' && action.path[0] === answer.from && action.path.at(-1) === answer.piece;
  });
  return trip && { step: trip.step, path: trip.action };
}

/** What each case answers on this drawing, without playing it. A case that cannot be read has no result: the code says why. */
export function resultsOf(html: string, doc: ResolvedDoc, only?: string): CaseResults {
  const source = sceneSourceOf(doc);
  if (!source) return NOTHING;
  const out = new Map<string, CaseResult>();
  try {
    const input = readScene(html, source);
    for (const scenario of scenariosIn(doc)) {
      const { id } = scenario;
      if (only !== undefined && only !== id) continue;
      const round = compileScenario(scenario, input);
      const { answer, isAsExpected } = round;
      const by = answeredBy(scenario, round);
      out.set(id, { ...(answer === undefined ? {} : { answer }), ...(isAsExpected === undefined ? {} : { isAsExpected }), ...(by ? { by } : {}) });
    }
  } catch {
    return out;
  }
  return out;
}

/** The results follow every change of the file; `only` counts one case, and `on` leaves the work for when it is seen. */
export function useCaseResults(on: boolean, only?: string): CaseResults {
  const html = usePreview((s) => s.html);
  const file = useFileDoc();
  const page = useDoc((s) => s.page);
  return useMemo(() => {
    const doc = on && file ? resolvedView(file, page) : undefined;
    return html !== undefined && doc ? resultsOf(html, doc, only) : NOTHING;
  }, [on, only, html, file, page]);
}
