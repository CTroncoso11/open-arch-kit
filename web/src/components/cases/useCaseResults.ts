import { useMemo, useState } from 'react';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { resolvedView } from 'oak-format/engine/model/look/resolve.js';
import type { ResolvedDoc } from 'oak-format/engine/model/look/resolve.js';
import type { CaseResult } from 'oak-format/engine/player/programs.js';
import { compileScenario, readScene, sceneSourceOf, scenariosIn, type SceneInput, type SceneSource } from 'oak-format/engine/scene/index.js';
import { answerOf, type ScenarioRound, type ScenarioSteps } from 'oak-format/engine/scene/scenario.js';
import { useDoc, useFileDoc } from '../../store/doc';
import { usePreview } from '../../store/preview';
import { actionAt, type ActionPlace } from '../canvas/player/action-tree';

export interface CaseAnswer extends CaseResult {
  /** The packet that says it. */
  by?: ActionPlace;
}
type CaseResults = ReadonlyMap<string, CaseAnswer>;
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

/** The last drawing that was read for each document: a case that opens finds what the list of them has read. */
const read = new WeakMap<ResolvedDoc, { html: string; scene: SceneInput }>();

function sceneOf(html: string, doc: ResolvedDoc, source: SceneSource): SceneInput {
  const known = read.get(doc);
  if (known?.html === html) return known.scene;
  const scene = readScene(html, source);
  read.set(doc, { html, scene });
  return scene;
}

/** What each case answers on this drawing, without playing it. A case that cannot be read has no result: the code says why. */
function resultsOf(html: string, doc: ResolvedDoc, only?: string): CaseResults {
  const source = sceneSourceOf(doc);
  if (!source) return NOTHING;
  const out = new Map<string, CaseResult>();
  try {
    const input = sceneOf(html, doc, source);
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

interface Drawn {
  html: string | undefined;
  file: JsonObject | undefined;
  page: string | undefined;
}

/** The file with its drawing. After an edit the drawing takes a moment to arrive: until then they are the ones of before, which go together. */
function useDrawn(): Drawn {
  const html = usePreview((s) => s.html);
  const file = useFileDoc();
  const page = useDoc((s) => s.page);
  const text = useDoc((s) => s.text);
  const isComing = usePreview((s) => s.source !== undefined && s.source !== text && s.error === undefined);
  const [drawn, setDrawn] = useState<Drawn>({ html, file, page });
  const isOld = drawn.html !== html || drawn.file !== file || drawn.page !== page;
  // Another page has other cases, and what is not drawn yet cannot be told from what will not be.
  if (!isOld || (isComing && drawn.page === page && drawn.html !== undefined)) return drawn;
  const now = { html, file, page };
  setDrawn(now);
  return now;
}

/** The results follow every change of the file, once it is drawn; `only` counts one case, and `on` leaves the work for when it is seen. */
export function useCaseResults(on: boolean, only?: string): CaseResults {
  const { html, file, page } = useDrawn();
  // On the way to another page, the drawing is still the one of before.
  const isOfPage = usePreview((s) => s.page) === (page ?? '');
  return useMemo(() => {
    const doc = on && file && isOfPage ? resolvedView(file, page) : undefined;
    return html !== undefined && doc ? resultsOf(html, doc, only) : NOTHING;
  }, [on, only, html, file, page, isOfPage]);
}
