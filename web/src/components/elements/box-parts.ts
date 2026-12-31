import { boxParts } from 'oak-format/engine/model/four/box-parts.js';
import { lookElements } from 'oak-format/engine/model/look/elements.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { findNode } from 'oak-format/engine/model/ops.js';
import { joinPath } from 'oak-format/engine/model/path.js';
import { filledParts, withFilled, type FilledPart } from '../../../../src/elements/element.ts';
import { currentDefinitions, currentDoc, currentFileDoc, useDoc, type HistoryMode } from '../../store/doc';
import { setAtPath } from '../../store/four-commands';
import { panelLevels } from '../styles/look';

/* What a box says inside its element. */

/** Where a box of the diagram on the canvas is in the file. */
export function boxPath(id: string): string | undefined {
  const file = currentFileDoc();
  const place = file && panelLevels(file, useDoc.getState().page).at(-1)?.place;
  const found = place && lookElements(place.owner).find(({ role, element }) => role === 'node' && element.id === id);
  return found && [place.at, joinPath(...found.path)].filter(Boolean).join('.');
}

/** The parts of the element of a box that the box can say. */
export function partsOfNode(id: string, doc: JsonObject | undefined = currentDoc()): FilledPart[] {
  const box = doc && findNode(doc, id);
  if (!box || (box.as === undefined && box.parts === undefined)) return [];
  return filledParts(boxParts(doc, currentDefinitions()).get(id)?.given, box.parts);
}

/** Writes one of them; an empty text goes back to what the element says. */
export function fillPart(id: string, name: string, value: string | undefined, mode?: HistoryMode): boolean {
  const doc = currentDoc();
  const box = doc && findNode(doc, id);
  const part = partsOfNode(id).find((one) => one.name === name);
  const path = boxPath(id);
  if (!box || !part || path === undefined) return false;
  return setAtPath(path, { parts: withFilled(box.parts, part, value === '' ? undefined : value) }, mode).changed;
}
