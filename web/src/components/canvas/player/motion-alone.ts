import { ACTIONS_MAX } from 'oak-format/engine/model/limits.js';
import { lookElements } from 'oak-format/engine/model/look/elements.js';
import { resolvedView, type ResolvedDoc } from 'oak-format/engine/model/look/resolve.js';
import { isOwnMotion } from 'oak-format/engine/model/look/table.js';
import { isObject, type Json, type JsonObject } from 'oak-format/engine/model/model.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import { produce } from 'oak-format/engine/model/path.js';
import type { ActionTarget } from 'oak-format/engine/model/scene/data.js';
import { walkJsonActions } from 'oak-format/engine/model/scene/walk.js';
import { fileWith, type SourceText } from '../../../export/variant';
import { currentFileDoc, useDoc } from '../../../store/doc';

/* An animation of the file by itself, on the pieces that use it: without the steps, and with the other pieces still. */

function targetIn(on: Json | undefined): ActionTarget | undefined {
  if (typeof on === 'string') return on;
  return isObject(on) && typeof on.from === 'string' && typeof on.to === 'string' ? { from: on.from, to: on.to } : undefined;
}

const stepsIn = (diagram: JsonObject): JsonObject[] => [
  ...(isObject(diagram.animate) ? objects(diagram.animate.steps) : []),
  ...objects(diagram.scenarios).flatMap(({ steps }) => objects(steps)),
  ...objects(diagram.taps),
];

/** The pieces of the first step that plays it; when no step does, those that move with it by themselves. */
export function motionUsers(diagram: ResolvedDoc, name: string): ActionTarget[] {
  for (const step of stepsIn(diagram)) {
    const found = walkJsonActions(step).flatMap(({ action }) => (action.do === 'play' && action.motion === name ? (targetIn(action.on) ?? []) : []));
    if (found.length > 0) return [...new Map(found.map((target) => [JSON.stringify(target), target])).values()];
  }
  return lookElements(diagram)
    .flatMap(({ role, element }) => (element.motion === name ? (targetIn(role === 'edge' || role === 'relation' ? element : element.id) ?? []) : []))
    .slice(0, ACTIONS_MAX);
}

/** `diagram` as it is written, and `seen` with its final look, which says what a style makes move. */
export function withMotionAlone(diagram: JsonObject, seen: ResolvedDoc, name: string, times: number): JsonObject {
  const actions = motionUsers(seen, name).map((on) => ({ do: 'play', motion: name, on, times }));
  const moving = new Set(lookElements(seen).flatMap(({ element, path }) => (isOwnMotion(element.motion) ? [path.join('.')] : [])));
  return produce(diagram, (draft) => {
    draft.animate = { preset: 'scene', loop: false, steps: [{ actions }] };
    // It would move twice, and what never stops makes the round longer.
    for (const { element, path } of lookElements(draft)) if (moving.has(path.join('.'))) element.motion = 'none';
  });
}

/** The open file with only that animation in its page; undefined when it cannot be read or nobody uses it. */
export function motionSource(name: string, times: number): SourceText | undefined {
  const { file, page } = useDoc.getState();
  const content = currentFileDoc();
  const seen = content && resolvedView(content, page);
  if (!file || !seen || motionUsers(seen, name).length === 0) return undefined;
  return fileWith(file, content, page, (diagram) => withMotionAlone(diagram, seen, name, times));
}
