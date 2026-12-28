import { useMemo } from 'react';
import type { ResolvedDoc } from 'oak-format/engine/model/look/resolve.js';
import { resolvedView } from 'oak-format/engine/model/look/resolve.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { isPlayable } from 'oak-format/engine/player/programs.js';
import { heatTimesOf, type HeatTimes } from '../../../export/variant';
import { useDoc, useFileDoc } from '../../../store/doc';

/** A diagram where a person can do something: touch a piece, choose a case or an instant. */
export interface Touchable {
  /** The whole file, as it is written. */
  content: JsonObject;
  page: string | undefined;
  /** The diagram of the page with its final look. */
  doc: ResolvedDoc;
  heat?: HeatTimes;
}

/** The open diagram, when there is something to touch in it; `on` leaves the work for when it is needed. */
export function useTouchable(on = true): Touchable | undefined {
  const content = useFileDoc();
  const page = useDoc((s) => s.page);
  return useMemo(() => {
    const doc = on && content ? resolvedView(content, page) : undefined;
    if (!content || !doc) return undefined;
    const heat = heatTimesOf(doc);
    return heat || isPlayable(doc) ? { content, page, doc, ...(heat ? { heat } : {}) } : undefined;
  }, [on, content, page]);
}
