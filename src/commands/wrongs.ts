import type { z } from 'zod';
import { findNode, placedIds, stepsOf, type Json, type JsonObject } from '../model/index.js';
import { actionCount } from '../model/animation.js';
import { levelsOf } from '../model/look/edit.js';
import { neededFormat } from 'oak-format/engine/model/look/format.js';
import { lookIssues, type LookIssue } from 'oak-format/engine/model/look/names.js';
import { actionListProblems, stepsProblems } from 'oak-format/engine/model/scene/rules.js';
import { BoxDataShape, RootDataShape } from 'oak-format/engine/specs/data.js';
import { FORMAT_DATA, FORMAT_STYLES, type Definitions } from 'oak-format/engine/specs/look.js';
import { commandsTexts } from '../i18n/commands.js';

/* What an edit must not leave wrong. What was wrong before it is not its fault, and does not stop it. */

/* A document never changes, and most of the time the one before an edit is the one after the last edit. */
const formats = new WeakMap<JsonObject, { needed: number | undefined }>();

function neededBy(doc: JsonObject): number | undefined {
  const known = formats.get(doc) ?? { needed: neededFormat(doc) };
  formats.set(doc, known);
  return known.needed;
}

const issues = new WeakMap<JsonObject, { shared: Definitions | undefined; format: number; found: LookIssue[] }>();

/** The first message that is there more times after than before. */
function firstNew(before: readonly LookIssue[], after: readonly LookIssue[]): string | undefined {
  const known = new Map<string, number>();
  for (const { message } of before) known.set(message, (known.get(message) ?? 0) + 1);
  return after.find(({ message }) => {
    const left = known.get(message) ?? 0;
    known.set(message, left - 1);
    return left <= 0;
  })?.message;
}

/** The format to read a document before and after an edit, which can be the first to need it. */
function formatToRead(before: JsonObject, after: JsonObject, shared: Definitions | undefined): number {
  const known = [shared?.format, before.format, after.format, neededBy(before), neededBy(after)];
  return Math.max(FORMAT_STYLES, ...known.flatMap((format) => (typeof format === 'number' ? [format] : [])));
}

/** The names and the limits of a file, or of a page with what its file shares. */
function namesIn(doc: JsonObject, shared: Definitions | undefined, format: number): LookIssue[] {
  const known = issues.get(doc);
  if (known && known.shared === shared && known.format === format) return known.found;
  const found = shared === undefined ? lookIssues({ ...doc, format }) : lookIssues(doc, format >= FORMAT_DATA ? { ...shared, format } : { ...shared });
  issues.set(doc, { shared, format, found });
  return found;
}

/** What an edit leaves wrong in the names of a file or of a page: a definition, an element or a connection that does not exist, or a limit that it passes. */
export function newProblem(before: JsonObject, after: JsonObject, shared?: Definitions): string | undefined {
  const format = formatToRead(before, after, shared);
  return firstNew(namesIn(before, shared, format), namesIn(after, shared, format));
}

const WITH_FORM = ['scenarios', 'taps', 'traces', 'heat'] as const satisfies readonly (keyof typeof RootDataShape)[];

const issuesOf = (schema: z.ZodType, value: Json | undefined, key: string): LookIssue[] => schema.safeParse(value).error?.issues.map(({ message }) => ({ path: [key], message })) ?? [];

function formIssues(diagram: JsonObject): LookIssue[] {
  const steps = stepsOf(diagram);
  return [
    ...steps.flatMap(({ actions }) => (actions === undefined ? [] : actionListProblems(actions))),
    ...stepsProblems(steps),
    ...WITH_FORM.flatMap((key) => issuesOf(RootDataShape[key], diagram[key], key)),
    ...(diagram.type === 'architecture' ? placedIds(diagram).flatMap((id) => issuesOf(BoxDataShape.endpoints, findNode(diagram, id)?.endpoints, id)) : []),
  ];
}

/** The same for the steps, the scenarios, the taps, the traces, the heat map and the rows of the boxes of a diagram, also with their form. */
export const newStepProblem = (before: JsonObject, after: JsonObject, shared?: Definitions): string | undefined => firstNew(formIssues(before), formIssues(after)) ?? newProblem(before, after, shared);

/** How many actions a file has, over all its pages. */
export const actionsIn = (file: JsonObject): number => levelsOf(file).reduce((sum, { owner }) => sum + actionCount(owner), 0);

/** The end of a summary: how many actions went away because what they name did. */
export function droppedActions(before: JsonObject, after: JsonObject): string {
  const dropped = before === after ? 0 : actionsIn(before) - actionsIn(after);
  return dropped > 0 ? commandsTexts().common.droppedActions(dropped) : '';
}
